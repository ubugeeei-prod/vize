"""Scratch LSP warm-reference custody; original wire and timing loop stay unchanged."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time
from urllib.parse import unquote, urlsplit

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


def cli_artifact(rows, root, target):
    root,target=root.resolve(),target.resolve()
    finished=[r for r in rows if r.get('reason')=='build-finished']
    assert len(finished)==1 and rows[-1]==finished[0] and finished[0]['success'] is True
    artifacts=[r for r in rows if r.get('reason')=='compiler-artifact' and r.get('executable')]
    assert len(artifacts)==1, 'missing/mixed CLI executable artifacts'
    artifact=artifacts[0]
    package=root/'crates/vize'
    assert Path(artifact['manifest_path']).resolve()==package/'Cargo.toml'
    identity=artifact['package_id']
    assert identity.startswith('path+file:') and '#' in identity
    assert Path(unquote(urlsplit(identity.removeprefix('path+')).path)).resolve()==package
    expected={'name':'vize','kind':['bin'],'crate_types':['bin']}
    assert all(artifact['target'][key]==value for key,value in expected.items())
    assert Path(artifact['target']['src_path']).resolve()==package/'src/main.rs'
    assert artifact['features']==['default','glyph','maestro']
    assert artifact['profile']=={'opt_level':'3','debuginfo':0,'debug_assertions':False,'overflow_checks':False,'test':False}
    assert artifact['fresh'] is False
    binary=Path(artifact['executable']).resolve()
    assert binary.is_relative_to(target) and binary.is_file()
    with binary.open('rb') as stream: assert stream.read(4)==b'\x7fELF'
    return binary,artifact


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


def finalize(records, images, configurations, manifest, output, failure):
    after={'campaignFailure':None if failure is None else {'type':type(failure).__name__,'message':str(failure)},'repositories':[],'images':[],'errors':[]}
    for record in records:
        row={'role':record['role'],'root':str(record['root']),'beforeReached':'before' in record}
        try:
            if not record['root'].exists():
                assert failure is not None
                row['state']='not-reached'
            else:
                receipt=tracked_receipt(record['root'],record['commit'])
                assert failure is not None or 'before' in record
                if 'before' in record:
                    assert receipt['observedSha256']==record['before']['observedSha256'] and receipt['root']==record['before']['root']
                row.update(state='verified',receipt=receipt)
        except BaseException as error:
            row.update(state='refused',error={'type':type(error).__name__,'message':str(error)})
            after['errors'].append(row)
        after['repositories'].append(row)
    for role in ['head','base','native']:
        row={'role':role}
        try:
            if role not in images:
                assert failure is not None
                row['state']='not-reached'
            else:
                image=images[role]
                values={str(path):sha(path.read_bytes()) for path in image['paths']}
                assert set(values.values())=={image['beforeSha256']}, 'missing/changed/mixed executed or retained ELF'
                image['afterSha256']=image['beforeSha256']
                row.update(state='verified',sha256=image['beforeSha256'],paths=values)
        except BaseException as error:
            row.update(state='refused',error={'type':type(error).__name__,'message':str(error)})
            after['errors'].append(row)
        after['images'].append(row)
    if 'linker' in manifest:
        try: assert sha(Path(manifest['linker']['path']).read_bytes())==manifest['linker']['sha256'], 'changed linker image'
        except BaseException as error:after['errors'].append({'linker':str(error)})
    after['configurations']=[]
    for checkout,before in configurations.items():
        try:
            current=config_files(Path(checkout))
            after['configurations'].append({'checkout':checkout,'before':before,'after':current})
            assert current==before, 'effective Cargo configuration changed'
        except BaseException as error:after['errors'].append({'configuration':checkout,'error':str(error)})
    after['state']='refused' if after['errors'] else ('partial' if failure is not None else 'complete')
    atomic_json(output/'custody-after.json',after)
    manifest['custodyAfter']=after
    manifest['images']={role:{**image,'paths':[str(p) for p in image['paths']]} for role,image in images.items()}
    atomic_json(output/'manifest.json',manifest)
    assert not after['errors'], f'final custody refused: {after["errors"]}'


def main():
    driver=Path(__file__).resolve().parent
    root=Path(git(driver,'rev-parse','--show-toplevel').decode().strip()).resolve()
    assert root==driver.parents[3]
    scratch=Path(os.environ['RUNNER_TEMP']).resolve()
    output=scratch/'lsp-virtual-warm-custody'
    assert not output.exists() and not output.is_symlink()
    output.mkdir()
    raw=output/'raw'
    raw.mkdir()
    contract=(driver/'contract.ts').read_text()
    commits={role:re.search(rf'^export const {role.upper()} = "([0-9a-f]{{40}})";',contract,re.M).group(1) for role in ['head','base']}
    assert commits=={'head':os.environ['HEAD_SOURCE_SHA'],'base':os.environ['BASE_SOURCE_SHA']}
    workflow=os.environ['GITHUB_WORKFLOW_SHA']
    assert re.fullmatch('[0-9a-f]{40}',workflow)
    records=[{'role':'driver','root':root,'commit':workflow}]
    records.extend({'role':role,'root':scratch/f'virtual-warm-{role}-source','commit':commit} for role,commit in commits.items())
    images={}
    configurations={}
    manifest={'schema':'vize.lsp.virtual-warm.custody','version':1,'driver':workflow,'commits':commits,'custodyAfter':{'state':'not-reached'},'scope':'Original end-to-end unchanged warm public references; seven ABBA blocks, original full wire, inputs, warmups, timed loop and CPU set. No isolated guard cost, stale-edit/publication/removal-race or native whole-product credit.'}
    atomic_json(output/'manifest.json',manifest)
    def save():atomic_json(output/'manifest.json',manifest)
    def command(label,argv,cwd=None,env=None,timeout=None):
        print(f'custody command {label}',flush=True)
        return recorded(raw,label,argv,cwd,env,timeout)
    def retain(role,path,*additional):
        data=path.read_bytes()
        assert data.startswith(b'\x7fELF'), f'{role} image must be ELF'
        destination=output/'binaries'/role/path.name
        destination.parent.mkdir(parents=True,exist_ok=True)
        destination.write_bytes(data)
        assert destination.read_bytes()==data
        images[role]={'beforeSha256':sha(data),'bytes':len(data),'paths':[path,destination,*additional]}
        manifest['imagesBefore']={name:{**image,'paths':[str(p) for p in image['paths']]} for name,image in images.items()}
        save()
        return destination
    def campaign():
        records[0]['before']=tracked_receipt(root,workflow)
        checkpoint(output,manifest,'driverBefore',records[0]['before'])
        # Retain exact driver and imported wire/metrics source closure from Git.
        relatives=['tools/benchmarks/scripts/lsp-virtual-warm','tools/benchmarks/scripts/lsp-vs-volar-metrics.ts','tests/differential/lsp-wire.ts','tests/differential/lsp-types.ts','.github/workflows/05-lsp-vs-volar.yml']
        archive=command('driver-source-archive',['git','-C',str(root),'archive','--format=tar.gz',workflow,'--',*relatives])
        (output/'driver-source-closure.tar.gz').write_bytes(archive)
        checkpoint(output,manifest,'driverSourceArchiveSha256',sha(archive))
        command('pure-original-wire-controls',['node','--test',str(driver/'contract.test.ts')],cwd=root)
        rustc=command('rustc',['rustc','-vV']).decode().strip()
        assert 'release: 1.100.0\n' in rustc and 'host: x86_64-unknown-linux-gnu\n' in rustc
        checkpoint(output,manifest,'rustc',rustc)
        cargo=command('cargo',['cargo','-V']).decode().strip()
        assert cargo.startswith('cargo 1.100.0 ')
        checkpoint(output,manifest,'cargo',cargo)
        environment={key:value for key,value in os.environ.items() if re.fullmatch(r'RUSTFLAGS|RUSTDOCFLAGS|RUSTC|RUSTC_BOOTSTRAP|RUSTC_WRAPPER|RUSTC_WORKSPACE_WRAPPER|RUSTUP_TOOLCHAIN|CARGO_ENCODED_RUSTFLAGS|CARGO_PROFILE_.*|CARGO_BUILD_.*|CARGO_TARGET_.*',key)}
        assert not any(value for key,value in environment.items() if key not in ['RUSTUP_TOOLCHAIN','CARGO_BUILD_JOBS']), 'unreviewed compiler/profile/wrapper override'
        manifest.update(rustc=rustc,cargo=cargo,buildEnvironment=environment)
        save()
        linker=scratch/'wild-install/wild'
        assert linker.is_file()
        manifest['linker']={'path':str(linker),'sha256':sha(linker.read_bytes()),'version':command('wild-version',[str(linker),'--version']).decode().strip()}
        save()
        lock=None
        # Complete and durably retain BOTH source inputs before the first
        # potentially long Cargo build. Partial/killed builds keep this proof.
        for record in records[1:]:
            role,checkout,commit=record['role'],record['root'],record['commit']
            assert not checkout.exists() and not checkout.is_symlink()
            command(role+'-clone',['git','clone','--shared','--no-checkout','--no-tags',str(root),str(checkout)])
            command(role+'-fetch',['git','fetch','--no-tags','--depth','1','https://github.com/ubugeeei-prod/vize.git',commit],cwd=checkout)
            command(role+'-checkout',['git','checkout','--detach',commit],cwd=checkout)
            record['before']=tracked_receipt(checkout,commit)
            atomic_json(output/(role+'-source-before.json'),record['before'])
            manifest.setdefault('sourceBefore',{})[role]=record['before']
            save()
            configurations[str(checkout)]=config_files(checkout)
            manifest['configurationsBefore']=configurations
            save()
            data=(checkout/'Cargo.lock').read_bytes()
            assert lock is None or data==lock
            lock=data
            (output/'Cargo.lock').write_bytes(data)
            checkpoint(output,manifest,'lockSha256',sha(data))
            target=scratch/f'virtual-warm-build-{role}'
            assert not target.exists() and not target.is_symlink()
            record['target']=target
            manifest.setdefault('targetsBefore',{})[role]={'path':str(target),'existed':False,'symlink':False}
            save()
            closure=source_archive_paths(checkout,commit)
            archive=command(role+'-source-archive-before',['git','archive','--format=tar.gz',commit,'--',*closure],cwd=checkout)
            archive_path=output/(role+'-source-closure.tar.gz')
            with archive_path.open('wb') as stream:
                stream.write(archive);stream.flush();os.fsync(stream.fileno())
            manifest.setdefault('sourceArchives',{})[role]={'sha256':sha(archive),'bytes':len(archive),'paths':closure,'retainedBeforeBuild':True}
            save()
        for record in records[1:]:
            role,checkout,commit,target=record['role'],record['root'],record['commit'],record['target']
            assert not target.exists() and not target.is_symlink()
            assert tracked_receipt(checkout,commit)['observedSha256']==record['before']['observedSha256']
            assert config_files(checkout)==configurations[str(checkout)]
            argv=['cargo','build','--locked','--profile','ci-opt','-p','vize','--target-dir',str(target),'--message-format=json']
            checkpoint(output,manifest,'activeBuild',{'role':role,'command':argv,'source':commit,'targetStartedEmpty':True})
            rows=[json.loads(line) for line in command(role+'-build',argv,cwd=checkout).splitlines()]
            executable,artifact=cli_artifact(rows,checkout,target)
            binary=scratch/f'virtual-warm-{role}'
            assert not binary.exists() and not binary.is_symlink()
            shutil.copy2(executable,binary)
            destination=retain(role,binary,executable)
            receipt={'schema':'vize.lsp.virtual-warm.build','version':1,'source':commit,'tree':record['before']['tree'],'checkout':str(checkout),'command':argv,'rustc':rustc,'cargo':cargo,'buildEnvironment':environment,'configFiles':configurations[str(checkout)],'lockSha256':sha(lock),'binary':str(binary),'binarySha256':images[role]['beforeSha256'],'binaryBytes':binary.stat().st_size,'cliVersion':command(role+'-version',[str(binary),'--version']).decode().strip(),'cargoArtifact':artifact,'targetStartedEmpty':True,'retainedImage':str(destination)}
            atomic_json(Path(str(binary)+'.json'),receipt)
            atomic_json(output/(role+'-build.json'),receipt)
            packages=sorted({str(Path(row['manifest_path']).parent.relative_to(checkout)) for row in rows if row.get('reason')=='compiler-artifact' and row.get('manifest_path') and Path(row['manifest_path']).is_relative_to(checkout)})
            assert {'crates/vize','crates/vize_maestro'}.issubset(packages)
            closure=manifest['sourceArchives'][role]['paths']
            assert all(any(Path(package).is_relative_to(Path(path)) for path in closure) for package in packages), 'compiled source outside retained prebuild archive'
            manifest.setdefault('compiledLocalPackages',{})[role]=packages
            save()
            assert tracked_receipt(checkout,commit)['observedSha256']==record['before']['observedSha256']
            assert config_files(checkout)==configurations[str(checkout)]
        assert images['head']['beforeSha256']!=images['base']['beforeSha256']
        command('install-original-shared-provider',['node',str(driver/'install.ts')],cwd=root)
        modules=scratch/'virtual-warm-tools/node_modules'
        native=modules/'@typescript/typescript-linux-x64/lib/tsc'
        package=json.loads((native.parent.parent/'package.json').read_text())
        assert package['version']=='7.0.2'
        retain('native',native)
        manifest['nativeProvider']={'package':package,'packageSha256':sha((native.parent.parent/'package.json').read_bytes())}
        save()
        wire=output/'wire'
        runtime={**os.environ,'VIZE_LSP_WARM_CUSTODY':'1','VIZE_LSP_WARM_EVIDENCE':str(wire),'VIZE_LSP_WARM_NATIVE_SHA256':images['native']['beforeSha256']}
        command('measure-original-warm-loop',['taskset','-c','0-7','node',str(driver/'measure.ts')],cwd=root,env=runtime)
        assert (wire/'observations.json').is_file() and (wire/'summary.unqualified.json').is_file()
        # The original summary bytes are retained as unqualified raw output
        # until every final custody guard has completed successfully.
    guarded(campaign,lambda error:finalize(records,images,configurations,manifest,output,error))
    wire=output/'wire'
    (wire/'summary.unqualified.json').rename(wire/'summary.json')
    manifest['state']='complete-custody-verified'
    save()


if __name__=='__main__':
    main()
