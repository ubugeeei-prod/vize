# Exact reviewed Options helpers; original native benchmark entry point is omitted.
import hashlib, json, os, signal, stat, subprocess
from pathlib import Path

def atomic_json(path, value):
    temporary=path.with_name(path.name+'.writing')
    with temporary.open('w') as stream:
        json.dump(value,stream,indent=2)
        stream.write('\n')
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(path)


def checkpoint(output, manifest, key, value):
    manifest[key]=value
    atomic_json(output/'manifest.json',manifest)


def recorded(raw, label, argv, cwd=None, env=None, timeout=None):
    """Child output goes directly to files; interrupted started status refuses."""
    raw.mkdir(parents=True,exist_ok=True)
    status=raw/(label+'.status.json')
    assert not any((raw/(label+suffix)).exists() for suffix in ['.status.json','.status.json.writing','.stdout','.stderr']), 'refusing reused command output'
    receipt={'state':'starting','argv':argv,'cwd':None if cwd is None else str(cwd),'timeoutSeconds':timeout,'pid':None}
    atomic_json(status,receipt)
    with (raw/(label+'.stdout')).open('wb') as stdout, (raw/(label+'.stderr')).open('wb') as stderr:
        try:
            child=subprocess.Popen(argv,cwd=cwd,env=env,stdout=stdout,stderr=stderr,start_new_session=True)
        except BaseException as error:
            receipt.update(state='failed-start',error={'type':type(error).__name__,'message':str(error)})
            atomic_json(status,receipt)
            raise
        receipt.update(state='started',pid=child.pid)
        atomic_json(status,receipt)
        try:
            code=child.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            os.killpg(child.pid,signal.SIGTERM)
            try: code=child.wait(timeout=10)
            except subprocess.TimeoutExpired:
                os.killpg(child.pid,signal.SIGKILL)
                code=child.wait()
            receipt.update(state='timed-out',returncode=code)
            atomic_json(status,receipt)
            raise
        receipt.update(state='completed',returncode=code,signal=(-code if code<0 else None))
        atomic_json(status,receipt)
    assert code==0, f'{label} failed with raw returncode {code}'
    return (raw/(label+'.stdout')).read_bytes()


def config_files(checkout):
    candidates=set()
    directory=checkout
    while True:
        candidates.update(directory/'.cargo'/name for name in ['config','config.toml'])
        if directory.parent==directory:break
        directory=directory.parent
    home=Path(os.environ.get('CARGO_HOME',str(Path.home()/'.cargo')))
    candidates.update(home/name for name in ['config','config.toml'])
    return [{'path':str(path),'sha256':sha(path.read_bytes())} for path in sorted(candidates) if path.exists()]


def source_archive_paths(root, commit):
    files=git(root,'ls-tree','-r','--full-tree','--name-only',commit).decode().splitlines()
    directories=sorted({str(Path(path).parent) for path in files if Path(path).name=='Cargo.toml' and str(Path(path).parent)!='.'},key=lambda path:(len(Path(path).parts),path))
    roots=[]
    for directory in directories:
        if not any(Path(directory).is_relative_to(Path(parent)) for parent in roots):roots.append(directory)
    assert 'crates/vize' in roots and any(Path('crates/vize_maestro').is_relative_to(Path(parent)) for parent in roots), 'missing reviewed CLI source roots'
    fixed=[path for path in ['Cargo.lock','Cargo.toml','.cargo','rust-toolchain.toml'] if (root/path).exists()]
    return fixed+roots


def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(root, *argv):
    return subprocess.check_output(['git','-C',str(root),*argv], stderr=subprocess.PIPE)


def blob(data):
    return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()


def tracked_receipt(root, commit, overlays=None, sparse=False):
    """Read every tracked byte, without relying on Git's stat/mtime cache."""
    overlays = overlays or {}
    assert git(root,'rev-parse','HEAD').decode().strip()==commit, 'mixed source HEAD'
    tree=git(root,'rev-parse',commit+'^{tree}').decode().strip()
    assert git(root,'write-tree').decode().strip()==tree, 'staged/index bytes changed'
    status=git(root,'status','--porcelain=v1','-z','--untracked-files=all','--ignored=matching')
    for row in status.split(b'\0'):
        if row:
            assert row[:3] in [b' M ',b'?? '] and row[3:].decode() in overlays, f'unexpected dirty/ignored input: {row!r}'
    skip=set()
    if sparse:
        skip={row[2:].decode() for row in git(root,'ls-files','-t','-z').split(b'\0') if row.startswith(b'S ')}
    canonical=hashlib.sha256()
    observed=hashlib.sha256()
    files,bytes_read,absent,links=0,0,0,0
    remaining=set(overlays)
    for entry in git(root,'ls-tree','-r','-z',commit).split(b'\0'):
        if not entry: continue
        info,name=entry.split(b'\t',1)
        mode,kind,original=info.decode().split()
        relative=name.decode()
        path=root/relative
        if mode=='160000':
            assert not path.exists() or (path.is_dir() and not any(path.iterdir())), 'unexpected populated gitlink'
            links+=1
            digest=original
            state='gitlink'
        elif not path.exists() and not path.is_symlink() and sparse and relative in skip:
            absent+=1
            digest=original
            state='sparse-absent'
        else:
            assert path.exists() or path.is_symlink(), f'missing tracked bytes: {relative}'
            if mode=='120000':
                assert path.is_symlink(), f'changed symlink mode: {relative}'
                data=os.fsencode(os.readlink(path))
            else:
                assert path.is_file() and not path.is_symlink(), f'changed regular mode: {relative}'
                assert bool(path.stat().st_mode & stat.S_IXUSR)==(mode=='100755'), f'changed executable mode: {relative}'
                data=path.read_bytes()
            expected=blob(overlays[relative]) if relative in overlays else original
            digest=blob(data)
            assert digest==expected, f'changed tracked bytes: {relative}'
            if relative in overlays: remaining.remove(relative)
            bytes_read+=len(data)
            files+=1
            state='present'
        canonical.update(name+b'\0'+mode.encode()+b'\0'+original.encode()+b'\0'+state.encode()+b'\n')
        observed.update(name+b'\0'+mode.encode()+b'\0'+digest.encode()+b'\0'+state.encode()+b'\n')
    for relative in sorted(remaining):
        path=root/relative
        assert path.is_file() and not path.is_symlink(), f'missing overlay: {relative}'
        data=path.read_bytes()
        assert data==overlays[relative], f'changed overlay bytes: {relative}'
        assert not path.stat().st_mode & stat.S_IXUSR, f'changed overlay mode: {relative}'
        observed.update(relative.encode()+b'\0overlay\0'+blob(data).encode()+b'\n')
        bytes_read+=len(data)
    return {'head':commit,'tree':tree,'trackedFilesRead':files,'bytesRead':bytes_read,'sparseAbsent':absent,'unpopulatedGitlinks':links,'canonicalSha256':canonical.hexdigest(),'observedSha256':observed.hexdigest(),'overlaySha256':{p:sha(data) for p,data in overlays.items()},'statusSha256':sha(status)}


def guarded(routine, finish):
    failure=None
    try:
        return routine()
    except BaseException as error:
        failure=error
        raise
    finally:
        finish(failure)


def atomic_bytes(path, data):
    temporary=path.with_name(path.name+'.writing')
    with temporary.open('wb') as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(path)

