"""Exact reviewed LSP94ff custody helper bodies; no measurement implementation."""
import hashlib,json,os,re,shutil,signal,stat,subprocess,sys,tempfile,time
from pathlib import Path
def sha(data):
    return hashlib.sha256(data).hexdigest()


def git(root, *argv):
    return subprocess.check_output(['git','-C',str(root),*argv], stderr=subprocess.PIPE, timeout=60)


def blob(data):
    return hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()


def physical_path(root, relative):
    parts=relative.split('/')
    assert relative and not Path(relative).is_absolute() and all(part not in ['', '.', '..'] for part in parts), 'unsafe tracked path'
    current=root
    for part in parts[:-1]:
        current=current/part
        assert current.is_dir() and not current.is_symlink(), f'changed physical parent directory: {relative}'
    return root/relative


def tracked_receipt(root, commit, overlays=None, sparse=False, selected=()):
    """Read every tracked byte, without relying on Git's stat/mtime cache."""
    assert not sparse, 'this full-source observer never permits sparse absent bytes'
    root=Path(root)
    assert not root.is_symlink(), 'changed physical root directory'
    root=root.resolve()
    assert Path(git(root,'rev-parse','--show-toplevel').decode().strip()).resolve()==root, 'full physical receipt requires actual Git root'
    assert len(commit)==40 and all(c in '0123456789abcdef' for c in commit), 'immutable commit required'
    overlays = overlays or {}
    assert git(root,'rev-parse','HEAD').decode().strip()==commit, 'mixed source HEAD'
    tree=git(root,'rev-parse',commit+'^{tree}').decode().strip()
    assert git(root,'write-tree').decode().strip()==tree, 'staged/index bytes changed'
    status=git(root,'status','--porcelain=v1','-z','--untracked-files=all','--ignored=matching')
    skip=set()
    if sparse:
        skip={row[2:].decode() for row in git(root,'ls-files','-t','-z').split(b'\0') if row.startswith(b'S ')}
    canonical=hashlib.sha256()
    observed=hashlib.sha256()
    files,bytes_read,absent,links=0,0,0,0
    remaining=set(overlays)
    entries=[]
    for entry in git(root,'ls-tree','-r','--full-tree','-z',commit).split(b'\0'):
        if not entry: continue
        info,name=entry.split(b'\t',1)
        mode,kind,original=info.decode().split()
        relative=name.decode()
        assert (mode,kind) in [('100644','blob'),('100755','blob'),('120000','blob'),('160000','commit')], 'unexpected tracked mode/type'
        path=physical_path(root,relative)
        length=None
        if mode=='160000':
            assert not path.is_symlink(), f'changed gitlink mode: {relative}'
            assert not path.exists() or (path.is_dir() and not any(path.iterdir())), f'unexpected populated gitlink: {relative}'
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
            length=len(data)
            files+=1
            state='symlink' if mode=='120000' else 'regular'
        entries.append({'path':relative,'mode':mode,'kind':kind,'expectedBlob':original,'actualBlob':digest,'state':state,'bytes':length})
        canonical.update(name+b'\0'+mode.encode()+b'\0'+original.encode()+b'\0'+state.encode()+b'\n')
        observed.update(name+b'\0'+mode.encode()+b'\0'+digest.encode()+b'\0'+state.encode()+b'\n')
    for relative in sorted(remaining):
        path=physical_path(root,relative)
        assert path.is_file() and not path.is_symlink(), f'missing overlay: {relative}'
        data=path.read_bytes()
        assert data==overlays[relative], f'changed overlay bytes: {relative}'
        assert not path.stat().st_mode & stat.S_IXUSR, f'changed overlay mode: {relative}'
        observed.update(relative.encode()+b'\0overlay\0'+blob(data).encode()+b'\n')
        bytes_read+=len(data)
    by_path={entry['path']:entry for entry in entries}
    selected_entries=[]
    for relative in selected:
        if relative in by_path:
            selected_entries.append(by_path[relative])
        else:
            assert relative not in overlays, 'selected absence is an overlay'
            # An absent parent is also a legitimate missing expected path, but
            # a present parent may never be a substituted symlink.
            parts=relative.split('/')
            assert relative and not Path(relative).is_absolute() and all(part not in ['', '.', '..'] for part in parts), 'unsafe selected path'
            current=root
            for part in parts:
                current=current/part
                assert not current.is_symlink(), f'changed selected path type: {relative}'
            assert not current.exists(), f'unexpected physically present selected path: {relative}'
            selected_entries.append({'path':relative,'mode':None,'kind':None,'expectedBlob':None,'actualBlob':None,'state':'expected-absent','bytes':None})
    for row in status.split(b'\0'):
        if row:
            assert row[:3] in [b' M ',b'?? '] and row[3:].decode() in overlays, f'unexpected dirty/ignored input: {row!r}'
    return {'head':commit,'tree':tree,'root':str(root),'trackedFilesRead':files,'bytesRead':bytes_read,'sparseAbsent':absent,'unpopulatedGitlinks':links,'canonicalSha256':canonical.hexdigest(),'observedSha256':observed.hexdigest(),'overlaySha256':{p:sha(data) for p,data in overlays.items()},'statusSha256':sha(status),'selected':selected_entries,'entries':entries}


def guarded(routine, finish):
    failure=None
    try:
        return routine()
    except BaseException as error:
        failure=error
        raise
    finally:
        finish(failure)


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


def source_archive_paths(root, commit):
    files=git(root,'ls-tree','-r','--full-tree','--name-only',commit).decode().splitlines()
    directories=sorted({str(Path(path).parent) for path in files if Path(path).name=='Cargo.toml' and str(Path(path).parent)!='.'},key=lambda path:(len(Path(path).parts),path))
    roots=[]
    for directory in directories:
        if not any(Path(directory).is_relative_to(Path(parent)) for parent in roots):roots.append(directory)
    assert 'crates/vize' in roots and any(Path('crates/vize_maestro').is_relative_to(Path(parent)) for parent in roots), 'missing reviewed CLI source roots'
    fixed=[path for path in ['Cargo.lock','Cargo.toml','.cargo','rust-toolchain.toml'] if (root/path).exists()]
    return fixed+roots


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
