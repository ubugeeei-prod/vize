"""Scratch complete original-script SFC observations; all raw receipts survive failure."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import stat
import signal
import time
import tempfile
from urllib.parse import unquote, urlsplit

SIDES = ('base', 'previous', 'rejected', 'head')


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


def root_tree_args(directory, commit, *paths):
    root=Path(git(directory,'rev-parse','--show-toplevel').decode().strip()).resolve()
    return ['git','-C',str(root),'ls-tree','-r','--name-only',commit,'--',*paths]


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


def custody_after(records, binaries, manifest, out, failure):
    after={'campaignFailure':None if failure is None else {'type':type(failure).__name__,'message':str(failure)},'repositories':[],'binaries':[],'errors':[]}
    for record in records:
        row={'role':record['role'],'root':str(record['root']),'beforeReached':record.get('before') is not None}
        try:
            receipt=tracked_receipt(record['root'],record['commit'],record['overlays'],record['sparse'])
            row['receipt']=receipt
            assert failure is not None or record.get('before') is not None, 'missing before custody receipt'
            if record.get('before') is not None:
                assert receipt['canonicalSha256']==record['before']['canonicalSha256'], 'mixed repository presence/tree'
                if not record['overlays']:
                    assert receipt['observedSha256']==record['before']['observedSha256'], 'changed repository bytes'
            row['state']='verified'
        except BaseException as error:
            row.update(state='refused',error={'type':type(error).__name__,'message':str(error)})
            after['errors'].append(row)
        after['repositories'].append(row)
    for side in SIDES:
        row={'side':side}
        try:
            if side not in binaries:
                row['state']='not-reached'
                assert failure is not None, 'successful campaign omitted measured executable'
            else:
                binary=binaries[side]
                retained=out/'binaries'/side/'options_original_program_profile'
                before=manifest['binaries'][side]['beforeSha256']
                actual=sha(binary.read_bytes())
                assert actual==sha(retained.read_bytes())==before, 'changed/missing/mixed measured executable'
                manifest['binaries'][side]['afterSha256']=actual
                row.update(state='verified',beforeSha256=before,afterSha256=actual,retainedSha256=sha(retained.read_bytes()))
        except BaseException as error:
            row.update(state='refused',error={'type':type(error).__name__,'message':str(error)})
            after['errors'].append(row)
        after['binaries'].append(row)
    after['configurations']=[]
    for checkout,before in manifest.get('configurationsBefore',{}).items():
        try:
            current=config_files(Path(checkout))
            after['configurations'].append({'checkout':checkout,'before':before,'after':current})
            assert current==before, 'effective Cargo configurations changed'
        except BaseException as error:
            after['errors'].append({'configuration':checkout,'error':str(error)})
    after['state']='refused' if after['errors'] else ('partial' if failure is not None or any(row['state']=='not-reached' for row in after['binaries']) else 'complete')
    atomic_json(out/'custody-after.json',after)
    manifest['custodyAfter']=after
    atomic_json(out/'manifest.json',manifest)
    assert not after['errors'], f"final custody refused: {after['errors']}"


def cargo_executable(rows, root, target, example):
    root,target,example=root.resolve(),target.resolve(),example.resolve()
    finished=[row for row in rows if row.get('reason')=='build-finished']
    assert len(finished)==1 and rows[-1]==finished[0] and finished[0]['success'] is True, 'missing/failed terminal build'
    artifacts=[row for row in rows if row.get('reason')=='compiler-artifact' and row.get('executable')]
    assert len(artifacts)==1, 'missing/mixed executable artifacts'
    artifact=artifacts[0]
    package=root/'crates/vize_atelier_sfc'
    assert Path(artifact['manifest_path']).resolve()==package/'Cargo.toml', 'foreign package manifest'
    package_id=artifact['package_id']
    assert package_id.startswith('path+file:') and '#' in package_id
    assert Path(unquote(urlsplit(package_id.removeprefix('path+')).path)).resolve()==package, 'foreign package/source identity'
    expected_target={'name':'options_original_program_profile','kind':['example'],'crate_types':['bin']}
    assert all(artifact['target'][key]==value for key,value in expected_target.items()), 'wrong executable target kind'
    assert Path(artifact['target']['src_path']).resolve()==example.resolve(), 'foreign example source'
    assert artifact['features']==['default','native'], 'unexpected product features'
    assert artifact['profile']=={'opt_level':'3','debuginfo':0,'debug_assertions':False,'overflow_checks':False,'test':False}, 'unexpected actual executable profile'
    assert artifact['fresh'] is False, 'reused executable artifact'
    binary=Path(artifact['executable']).resolve()
    assert binary.is_relative_to(target.resolve()) and binary.is_file(), 'executable escaped independent target'
    assert binary.read_bytes().startswith(b'\x7fELF'), 'measured executable is not ELF'
    return binary,artifact


def instructions(content, stderr):
    def one(pattern):
        found = re.findall(pattern, content, re.M)
        assert len(found) == 1, f"missing/duplicate {pattern}"
        return found[0]
    assert one(r"^events: (.+)$").split() == ["Ir"]
    positions = len(one(r"^positions: (.+)$").split())
    header = list(map(int, one(r"^summary: ([0-9 ]+)$").split()))
    footer = list(map(int, one(r"^totals: ([0-9 ]+)$").split()))
    assert len(header) == len(footer) == 1
    count = footer[0]
    assert count > 0 and header[0] in [0, count]
    collected = re.findall(r"^==[0-9]+== Collected :\s+([0-9 ]+)$", stderr, re.M)
    assert len(collected) == 1 and int(collected[0].strip()) == count
    exclusive, association = 0, False
    for line in content.splitlines():
        if line.startswith("calls="):
            association = True
        elif line and line[0] in "*+-0123456789":
            costs = line.split()[positions:]
            if association:
                association = False
            elif costs:
                exclusive += int(costs[0])
    assert exclusive == count, "exclusive body/footer mismatch"
    return count


def custody_controls():
    count=0
    def refuse(routine):
        nonlocal count
        try:
            routine()
        except AssertionError:
            count+=1
            return
        raise AssertionError('invalid custody/build evidence admitted')
    with tempfile.TemporaryDirectory(prefix='vize-options-custody-') as temporary:
        temporary=Path(temporary)
        root=temporary/'source'
        root.mkdir()
        subprocess.run(['git','init','-q',str(root)],check=True)
        git(root,'config','user.name','Observer control')
        git(root,'config','user.email','observer-control@example.invalid')
        source=root/'source.rs'
        original=b'fn clean() {}\n'
        source.write_bytes(original)
        git(root,'add','source.rs')
        git(root,'commit','-qm','control source')
        commit=git(root,'rev-parse','HEAD').decode().strip()
        before=tracked_receipt(root,commit)
        assert before['trackedFilesRead']==1 and before['bytesRead']==len(original)
        nested=root/'nested/driver/workdir'
        nested.mkdir(parents=True)
        assert subprocess.check_output(root_tree_args(nested,commit,'source.rs'))==b'source.rs\n'
        assert git(nested,'ls-tree','-r','--name-only',commit,'--','source.rs')==b''
        count+=1
        # Even an assumed-unchanged index/stat-cache entry cannot hide bytes.
        git(root,'update-index','--assume-unchanged','source.rs')
        source.write_bytes(b'fn wrong() {}\n')
        refuse(lambda:tracked_receipt(root,commit))
        source.write_bytes(original)
        git(root,'update-index','--no-assume-unchanged','source.rs')
        source.unlink()
        refuse(lambda:tracked_receipt(root,commit))
        source.write_bytes(original)
        ignored=root/'ignored.tmp'
        (root/'.git/info/exclude').write_text('ignored.tmp\n')
        ignored.write_text('unreviewed')
        refuse(lambda:tracked_receipt(root,commit))
        ignored.unlink()
        git(root,'commit','--allow-empty','-qm','mixed HEAD')
        refuse(lambda:tracked_receipt(root,commit))
        git(root,'reset','--hard',commit)
        overlays={'source.rs':original+b'// exact benchmark reexport\n','example.rs':b'fn main() {}\n','capture.rs':b'fn capture() {}\n'}
        for name,data in overlays.items(): (root/name).write_bytes(data)
        permitted=tracked_receipt(root,commit,overlays)
        assert permitted['canonicalSha256']==before['canonicalSha256']
        assert permitted['observedSha256']!=before['observedSha256']
        (root/'capture.rs').write_bytes(b'wrong capture\n')
        refuse(lambda:tracked_receipt(root,commit,overlays))
        (root/'capture.rs').write_bytes(overlays['capture.rs'])
        out=temporary/'evidence'
        out.mkdir()
        binaries={}
        manifest={'binaries':{}}
        for side in SIDES:
            binary=temporary/f'{side}.elf'
            data=b'\x7fELF control '+side.encode()
            binary.write_bytes(data)
            binaries[side]=binary
            retained=out/'binaries'/side/'options_original_program_profile'
            retained.parent.mkdir(parents=True)
            retained.write_bytes(data)
            manifest['binaries'][side]={'beforeSha256':sha(data)}
        records=[{'role':'control','root':root,'commit':commit,'overlays':overlays,'sparse':False,'before':before}]
        def finish(error): custody_after(records,binaries,manifest,out,error)
        def build_failure(): raise RuntimeError('authored build/runtime/parser failure')
        try:
            guarded(build_failure,finish)
        except RuntimeError:
            after=json.loads((out/'custody-after.json').read_text())
            assert after['state']=='partial' and after['campaignFailure']['message']=='authored build/runtime/parser failure'
            assert all(row['state']=='verified' for row in after['repositories']+after['binaries'])
            count+=1
        else: raise AssertionError('failed campaign returned accepted result')
        # A successful routine cannot bypass the finally refusal, and a body
        # failure still audits every source/image while retaining both causes.
        source.write_bytes(b'changed after execution\n')
        refuse(lambda:guarded(lambda:'would accept',finish))
        source.write_bytes(overlays['source.rs'])
        binaries['base'].write_bytes(b'\x7fELF mixed image')
        try:
            guarded(build_failure,finish)
        except AssertionError as error:
            assert isinstance(error.__context__,RuntimeError)
            after=json.loads((out/'custody-after.json').read_text())
            assert after['state']=='refused' and len(after['binaries'])==4 and after['binaries'][0]['state']=='refused'
            count+=1
        else: raise AssertionError('finally admitted mixed image after runtime failure')
        binaries['base'].write_bytes((out/'binaries/base/options_original_program_profile').read_bytes())
        retained=out/'binaries/head/options_original_program_profile'
        head_bytes=retained.read_bytes()
        retained.unlink()
        refuse(lambda:guarded(lambda:'would accept',finish))
        retained.write_bytes(head_bytes)
        # The retained rejected source is a measured fourth control, not merely
        # a metadata label: a missing or changed fourth ELF must also refuse.
        rejected=binaries.pop('rejected')
        refuse(lambda:guarded(lambda:'would accept',finish))
        binaries['rejected']=rejected
        rejected_bytes=rejected.read_bytes()
        rejected.write_bytes(b'\x7fELF wrong rejected control')
        refuse(lambda:guarded(lambda:'would accept',finish))
        rejected.write_bytes(rejected_bytes)
        refuse(lambda:guarded(lambda:'would accept',lambda error:custody_after(records,{},manifest,out,error)))
        package=root/'crates/vize_atelier_sfc'
        package.mkdir(parents=True)
        example=package/'examples/options_original_program_profile.rs'
        example.parent.mkdir()
        example.write_text('fn main() {}\n')
        target=temporary/'target'
        target.mkdir()
        executable=target/'ci-opt/examples/options_original_program_profile'
        executable.parent.mkdir(parents=True)
        executable.write_bytes(b'\x7fELF compiler artifact control')
        artifact={'reason':'compiler-artifact','package_id':package.as_uri().replace('file:','path+file:')+'#0.474.0','manifest_path':str(package/'Cargo.toml'),'target':{'name':'options_original_program_profile','kind':['example'],'crate_types':['bin'],'src_path':str(example)},'features':['default','native'],'profile':{'opt_level':'3','debuginfo':0,'debug_assertions':False,'overflow_checks':False,'test':False},'fresh':False,'executable':str(executable)}
        terminal={'reason':'build-finished','success':True}
        assert cargo_executable([artifact,terminal],root,target,example)[0]==executable.resolve()
        variants=[]
        for key,value in [('package_id',(temporary/'foreign').as_uri().replace('file:','path+file:')+'#0.474.0'),('manifest_path',str(temporary/'foreign/Cargo.toml')),('fresh',True),('features',[]),('executable',str(binaries['head'])),('executable',str(target/'missing-executable'))]:
            variants.append([{**artifact,key:value},terminal])
        variants.extend([
            [{**artifact,'target':{**artifact['target'],'kind':['bin']}},terminal],
            [{**artifact,'target':{**artifact['target'],'src_path':str(root/'wrong.rs')}},terminal],
            [{**artifact,'profile':{**artifact['profile'],'opt_level':'0'}},terminal],
            [{**artifact,'profile':{**artifact['profile'],'debuginfo':2}},terminal],
            [artifact], [artifact,{**terminal,'success':False}], [artifact,artifact,terminal],
        ])
        for changed in variants: refuse(lambda changed=changed:cargo_executable(changed,root,target,example))
    print(f'{count} real missing/changed/ignored/mixed/finally/build-admission controls passed')


def self_test():
    good = "positions: line\nevents: Ir\nsummary: 0\nfn=original\n1 12\ncfn=helper\ncalls=1 1\n1 9\nfn=helper\n1 9\ntotals: 21\n"
    stderr = "==42== Collected : 21\n"
    assert instructions(good, stderr) == 21
    bad = [(good.replace("totals: 21", "totals: 0"), stderr),
           (good.replace("totals: 21\n", ""), stderr),
           (good + "totals: 21\n", stderr),
           (good.replace("summary: 0", "summary: 22"), stderr),
           (good.replace("Ir", "Dr"), stderr),
           (good.replace("1 12", "1 11"), stderr),
           (good, stderr.replace("21", "20")), (good, "")]
    for content, receipt in bad:
        try:
            instructions(content, receipt)
        except AssertionError:
            continue
        raise AssertionError("invalid instruction evidence admitted")
    print("8 invalid/empty/duplicate/header/body/footer/collected controls passed")
    custody_controls()


def archive_driver(root, commit, paths, out, manifest, command):
    data=command('driver-original-archive',['git','-C',str(root),'archive','--format=tar.gz',commit,'--',*paths])
    atomic_bytes(out/'source-closure-driver.tar.gz',data)
    checkpoint(out,manifest,'driverSourceArchive',{'commit':commit,'sha256':sha(data),'bytes':len(data),'paths':paths,'retainedBeforeFirstBuild':True})


def prepare_sources(roots, commits, driver, out, manifest, records, changed, command):
    """Retain every original source and configuration before any Cargo build."""
    lock=None
    for side,root in roots.items():
        commit=commits[side]
        assert re.fullmatch('[0-9a-f]{40}',commit)
        record=next(record for record in records if record['role']==side)
        assert tracked_receipt(root,commit)['observedSha256']==record['before']['observedSha256']
        assert command(f'{side}-head',['git','rev-parse','HEAD'],cwd=root).decode().strip()==commit
        assert not command(f'{side}-clean',['git','status','--porcelain'],cwd=root)
        data=(root/'Cargo.lock').read_bytes()
        assert lock is None or data==lock
        lock=data
        atomic_bytes(out/'Cargo.lock',data)
        manifest['lockSha256']=sha(data)
        manifest.setdefault('configurationsBefore',{})[str(root)]=config_files(root)
        checkpoint(out,manifest,'sourcePreparation',{'side':side,'phase':'lock-and-effective-configurations-retained'})
        for rel in changed:
            path=root/rel
            if not path.exists(): continue
            data=path.read_bytes()
            assert command(f'{side}-source-{len(manifest["sources"])}',['git','show',f'{commit}:{rel}'],cwd=root)==data
            dest=out/'sources'/side/rel
            dest.parent.mkdir(parents=True,exist_ok=True)
            atomic_bytes(dest,data)
            manifest['sources'].append({'side':side,'path':rel,'sha256':sha(data),'bytes':len(data)})
            atomic_json(out/'manifest.json',manifest)
        target=out/f'target-{side}'
        assert not target.exists() and not target.is_symlink(), 'refusing reused/symlink Cargo target'
        manifest.setdefault('targetsBefore',{})[side]={'path':str(target),'existed':False,'symlink':False}
        atomic_json(out/'manifest.json',manifest)
        closure=source_archive_paths(root,commit)
        required=['crates/vize_atelier_sfc','davinci/vize_l2','upstream/forks/oxc_parser','tools/benchmarks/crates/davinci_harness']
        assert all(any(Path(package).is_relative_to(Path(prefix)) for prefix in closure) for package in required), 'missing measured source from prebuild archive'
        archive=command(side+'-archive-before',['git','archive','--format=tar.gz',commit,'--',*closure],cwd=root)
        atomic_bytes(out/f'source-closure-{side}.tar.gz',archive)
        manifest.setdefault('sourceArchives',{})[side]={'gitCommit':commit,'sha256':sha(archive),'bytes':len(archive),'paths':closure,'retainedBeforeFirstBuild':True}
        checkpoint(out,manifest,'sourcePreparation',{'side':side,'phase':'original-source-archive-retained'})
    assert set(manifest['sourceArchives'])==set(SIDES)
    return lock


def atomic_bytes(path, data):
    temporary=path.with_name(path.name+'.writing')
    with temporary.open('wb') as stream:
        stream.write(data)
        stream.flush()
        os.fsync(stream.fileno())
    temporary.replace(path)


def execute_build(side, argv, root, build_env, out, manifest, command):
    assert manifest['driverSourceArchive']['retainedBeforeFirstBuild'] is True, 'original driver archive is required before first build'
    assert set(manifest['sourceArchives'])==set(SIDES), 'every original source archive is required before the first build'
    assert all(row['retainedBeforeFirstBuild'] for row in manifest['sourceArchives'].values())
    assert set(manifest['targetsBefore'])==set(SIDES)
    assert config_files(root)==manifest['configurationsBefore'][str(root)], 'changed effective Cargo configuration'
    checkpoint(out,manifest,'activeBuild',{'side':side,'argv':argv,'cwd':str(root),'targetStartedEmpty':True,'compilerEnvironment':{key:build_env.get(key) for key in ['CARGO_TARGET_DIR','CARGO_INCREMENTAL','RUSTFLAGS','SOURCE_DATE_EPOCH','RUSTUP_TOOLCHAIN']}})
    return command(side+'-build',argv,cwd=root,env=build_env)


def main():
    base_dir, previous_dir, rejected_dir, head_dir, out = [Path(p).resolve() for p in sys.argv[1:6]]
    commits = dict(zip(SIDES, sys.argv[6:10]))
    roots = dict(zip(commits, [base_dir, previous_dir, rejected_dir, head_dir]))
    driver = Path(__file__).resolve().parent
    out.mkdir(parents=True, exist_ok=False)
    raw = out / 'raw'
    raw.mkdir()
    def command(label, argv, cwd=None, env=None, timeout=7200):
        return recorded(raw,label,argv,cwd,env,timeout)
    manifest = {
        'schema':'vize.options-original-program.observation', 'commits':commits,
        'retainedRejectedCampaign':{'source':'502c159728df08601f1916e7fbf0d1410edec788','run':47417804846,'comparisonRefusals':168,'allocationPeak':98,'instructions':70},
        'driver':os.environ['GITHUB_WORKFLOW_SHA'], 'sources':[], 'binaries':{}, 'driverSources':[],
        'custodyAfter':{'state':'not-reached','reason':'finally audit has not completed'},
        'scope':'Complete unchanged public capture: SFC parse and option construction, actual compile, original Program parse/producer/observer construction+finish/drop including fallback, complete Result serialization and owned intermediate destruction. Original input JSON loading and final returned JSON destruction outside. Debug options and JSON serialization are measured identically; absolute instruction counts are compared. No wall timing, shipping-binary or native-product admission credit.',
        'standaloneHeld':'Native-only runs47389726741/47392953980/47397141053 each retained22 cold/warm instruction regressions. This full-pipeline campaign cannot erase those results.',
        'warmups':16, 'repetitions':3, 'cache':'Fresh independent target per source, no reusable Actions cache',
    }
    def receipt():
        atomic_json(out/'manifest.json',manifest)
    binaries={}
    records=[{'role':'driver','root':driver.parents[3],'commit':manifest['driver'],'sparse':True,'overlays':{}}]
    records.extend({'role':side,'root':root,'commit':commits[side],'sparse':False,'overlays':{}} for side,root in roots.items())
    def campaign():
        assert len(commits)==4 and all(re.fullmatch('[0-9a-f]{40}',commit) for commit in commits.values())
        for record in records:
            record['before']=tracked_receipt(record['root'],record['commit'],sparse=record['sparse'])
            manifest.setdefault('custodyBefore',{})[record['role']]=record['before']
            receipt()
        receipt()
        for name, args in [('rustc',['rustc','-Vv']),('cargo',['cargo','--version']),('valgrind',['valgrind','--version']),('uname',['uname','-a']),('packages',['dpkg-query','-W','valgrind','libc6'])]:
            output=command(name,args)
            manifest.setdefault('toolchainBefore',{})[name]={'stdout':output.decode(),'sha256':sha(output)}
            receipt()
        assert (raw/'valgrind.stdout').read_text().strip() == 'valgrind-3.22.0'
        assert 'release: 1.100.0\n' in (raw/'rustc.stdout').read_text()
        assert 'host: x86_64-unknown-linux-gnu\n' in (raw/'rustc.stdout').read_text()
        assert (raw/'cargo.stdout').read_text().startswith('cargo 1.100.0 ')
        compiler_keys=['RUSTC','RUSTC_WRAPPER','RUSTC_WORKSPACE_WRAPPER','RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','CARGO_BUILD_TARGET','CARGO_TARGET_DIR','CARGO_BUILD_BUILD_DIR']
        compiler_keys.extend(sorted(key for key in os.environ if key.startswith(('CARGO_PROFILE_','CARGO_TARGET_','CARGO_BUILD_')) and key!='CARGO_BUILD_JOBS'))
        compiler_keys.extend(['RUSTC_BOOTSTRAP','RUSTDOCFLAGS'])
        manifest['inheritedCompilerEnvironment']={key:os.environ.get(key) for key in compiler_keys}
        receipt()
        assert not any(os.environ.get(key) for key in compiler_keys if key != 'RUSTFLAGS'), 'unreviewed build override or wrapper'
        manifest['effectiveCompilerEnvironment']={'RUSTFLAGS':'-C target-cpu=x86-64','CARGO_INCREMENTAL':'0','SOURCE_DATE_EPOCH':'1795532544','RUSTUP_TOOLCHAIN':'1.100.0','targetDirectories':'independent source-specific evidence/target-*'}
        receipt()
        assert command('driver-head',['git','-C',str(driver),'rev-parse','HEAD']).decode().strip() == manifest['driver']
        driver_rel = 'tools/benchmarks/observations/options-original-program/'
        workflow_rel = '.github/workflows/options-original-program-observation.yml'
        files = sorted(command('driver-file-list',root_tree_args(driver,manifest['driver'],driver_rel,workflow_rel)).decode().splitlines())
        assert len(files) >= 10 and workflow_rel in files
        for rel in files:
            path = driver/Path(rel).name if rel.startswith(driver_rel) else driver.parents[3]/rel
            data = path.read_bytes()
            assert command(f'driver-file-{len(manifest["driverSources"])}',['git','-C',str(driver),'show',f'{manifest["driver"]}:{rel}']) == data
            dest = out/'driver'/rel
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(data)
            manifest['driverSources'].append({'path':rel,'sha256':sha(data),'bytes':len(data)})
            receipt()
        archive_driver(driver.parents[3],manifest['driver'],files,out,manifest,command)
        spec_bytes=(driver/'cases.json.txt').read_bytes()
        assert sha(spec_bytes)=='c355c7e4c53b4b112f2c31ae4157ad9e80c50860a17121b10989f06215329964'
        spec=json.loads(spec_bytes)
        base_expected=json.loads((driver/'base.expected.json.txt').read_bytes())
        previous_expected=json.loads((driver/'previous.expected.json.txt').read_bytes())
        assert sha((driver/'base.expected.json.txt').read_bytes())=='4f58d9d9c4a347db2b8da65d7aa0c64a89c4eacc0dcee34336cdc85f200aa16a'
        assert sha((driver/'previous.expected.json.txt').read_bytes())=='635a6048becc0c95d927f7d87dab740011d6461ef0bc1d6b2f0f9f22d6fd154f'
        assert base_expected['caseSpec']==previous_expected['caseSpec']==spec
        assert len(spec['cases'])==30 and len({row['id'] for row in spec['cases']})==30
        assert spec['targets']==['dom','ssr','vapor'] and spec['sourceMaps']==[False,True]
        assert len(base_expected['rows'])==len(previous_expected['rows'])==180
        for name in ['control-deep-unrelated-block','control-fixed-deep-var-shadow']:
            case=next(row for row in spec['cases'] if row['id']==name)
            assert '{'*2048 in case['source'] and '}'*2048 in case['source']
        expected={'base':base_expected['rows'],'previous':previous_expected['rows'],'rejected':previous_expected['rows'],'head':previous_expected['rows']}
        assert sum(a==b for a,b in zip(expected['base'],expected['head']))==164
        manifest['comparisonRows']={'base..head':164,'previous..head':180,'rejected..head':180,'baseChangedBehaviorRowsHeld':16}
        (out/'cases.json').write_bytes(spec_bytes)
        command('fetch-comparison-base',['git','fetch','--depth=1','origin',commits['base']],cwd=head_dir)
        changed=command('candidate-paths',['git','diff','--name-only',commits['base'],commits['head']],cwd=head_dir).decode().splitlines()
        assert changed==json.loads((driver/'reviewed-source-paths.json').read_text()), 'source outside reviewed closure'
        command('candidate-patch',['git','diff','--binary',commits['base'],commits['head']],cwd=head_dir)
        lock=prepare_sources(roots,commits,driver,out,manifest,records,changed,command)
        injection='\n#[cfg(all(feature = "instruction-counts", target_os = "linux", target_arch = "x86_64"))]\npub use valgrind_requests;\n'
        for side,root in roots.items():
            commit=commits[side]
            target=out/f'target-{side}'
            assert not target.exists() and not target.is_symlink(), 'refusing reused/symlink Cargo target'
            example=root/'crates/vize_atelier_sfc/examples/options_original_program_profile.rs'
            capture=example.with_name('options_original_public_capture.rs')
            assert not example.exists() and not capture.exists()
            harness=root/'tools/benchmarks/crates/davinci_harness/src/lib.rs'
            original=harness.read_text()
            assert original.count('pub mod alloc;\n')==1
            record=next(record for record in records if record['role']==side)
            record['overlays']={str(example.relative_to(root)):(driver/'profile.rs').read_bytes(),str(capture.relative_to(root)):(driver/'options_original_public_capture.rs').read_bytes(),str(harness.relative_to(root)):original.replace('pub mod alloc;\n',injection+'\npub mod alloc;\n').encode()}
            for relative,data in record['overlays'].items():
                (root/relative).write_bytes(data)
            # Benchmark-only reexport of its existing optional dependency. No Cargo
            # dependency, feature recipe, lockfile or product module is changed.
            command(f'{side}-measurement-injection',['git','diff','--binary','--','tools/benchmarks/crates/davinci_harness/src/lib.rs'],cwd=root)
            manifest.setdefault('measurementInjection',{})[side]={'harnessOriginalSha256':sha(original.encode()),'harnessCompiledSha256':sha(harness.read_bytes()),'profileSha256':sha(example.read_bytes()),'publicCaptureSha256':sha(capture.read_bytes())}
            build_env={**os.environ,'CARGO_TARGET_DIR':str(target),'CARGO_INCREMENTAL':'0','RUSTFLAGS':'-C target-cpu=x86-64','SOURCE_DATE_EPOCH':'1795532544'}
            argv=['cargo','build','--locked','--profile','ci-opt','-p','vize_atelier_sfc','--features','davinci_harness/instruction-counts','--example','options_original_program_profile','--message-format=json']
            receipt()
            build=execute_build(side,argv,root,build_env,out,manifest,command)
            rows=[json.loads(line) for line in build.splitlines()]
            binary,artifact=cargo_executable(rows,root,target,example)
            manifest.setdefault('actualCargoArtifacts',{})[side]=artifact
            receipt()
            binaries[side]=binary
            retained=out/'binaries'/side/'options_original_program_profile'
            retained.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(binary,retained)
            digest=sha(binary.read_bytes())
            assert sha(retained.read_bytes())==digest
            manifest['binaries'][side]={'beforeSha256':digest,'retainedSha256':digest,'bytes':binary.stat().st_size,'cargoReportedFresh':False,'independentTarget':True,'recipe':['ci-opt','davinci_harness/instruction-counts','target-cpu=x86-64']}
            assert (root/'Cargo.lock').read_bytes()==lock
            assert example.read_bytes()==(driver/'profile.rs').read_bytes() and capture.read_bytes()==(driver/'options_original_public_capture.rs').read_bytes()
            assert harness.read_text()==original.replace('pub mod alloc;\n',injection+'\npub mod alloc;\n')
            packages=sorted({str(Path(row['manifest_path']).parent.relative_to(root)) for row in rows if row.get('reason')=='compiler-artifact' and row.get('manifest_path') and Path(row['manifest_path']).is_relative_to(root)})
            assert {'crates/vize_atelier_sfc','davinci/vize_l2','upstream/forks/oxc_parser','tools/benchmarks/crates/davinci_harness'}.issubset(packages), 'incomplete compiled source closure'
            closure=manifest['sourceArchives'][side]['paths']
            assert all(any(Path(package).is_relative_to(Path(prefix)) for prefix in closure) for package in packages), 'compiled source outside prebuild archive'
            manifest.setdefault('compiledLocalPackages',{})[side]=packages
            receipt()
        manifest['lockSha256']=sha(lock)
        assert len({row['beforeSha256'] for row in manifest['binaries'].values()})==4, 'wrong-source/shared binary'
        receipt()
        guest={'PATH':'/usr/bin:/bin','LANG':'C','LC_ALL':'C','MIMALLOC_RESERVE_OS_MEMORY':'128MiB','MIMALLOC_PURGE_DELAY':'-1','MIMALLOC_VERBOSE':'1','GLIBC_TUNABLES':'glibc.cpu.hwcaps=-AVX,-AVX2,-AVX512F,-AVX512VL,-AVX512BW,-AVX_Fast_Unaligned_Load,-ERMS,-FSRM,-Prefer_ERMS,-Prefer_FSRM,-SSSE3,-SSE4_1,-SSE4_2'}
        manifest['guestEnvironment']=guest
        results=[]
        probe=out/'probe'
        def run(side,index,mode,warm,repetition):
            if probe.exists() or probe.is_symlink(): probe.unlink()
            probe.symlink_to(binaries[side])
            label=f'{index:03}-{warm}-{mode}-{repetition}-{side}'
            argv=[str(probe),str(out/'cases.json'),str(index),mode,warm]
            env=dict(guest)
            if mode=='ir':
                env['VIZE_INSTRUCTION_COUNTS']='1'
                counter=raw/f'{label}.callgrind'
                argv=['valgrind','--tool=callgrind','--instr-atstart=no','--cache-sim=no','--branch-sim=no','--error-exitcode=97',f'--callgrind-out-file={counter}',*argv]
            output=command(label,argv,env=env,timeout=300)
            packet=json.loads(output)
            assert packet['packet']==expected[side][index], f'{label}: complete immutable public packet changed'
            assert packet['index']==index and packet['mode']==mode and packet['warm']==(warm=='warm')
            case=spec['cases'][index//6]
            assert packet['sourceBytes']==len(case['source'].encode())
            if mode=='alloc':
                assert set(packet['allocation'])=={'calls','peakBytesOverStart'}
                assert all(type(value) is int and value>0 for value in packet['allocation'].values()), 'vacuous allocation observation'
            else:
                assert packet['allocation'] is None
            packet.update({'side':side,'id':case['id'],'repetition':repetition})
            if mode=='ir':
                assert list(raw.glob(f'{label}.callgrind*'))==[counter], 'duplicate/split counter dumps'
                packet['instructions']=instructions(counter.read_text(),(raw/f'{label}.stderr').read_text())
            results.append(packet)
            # Each JSONL line is one complete packet; avoid repeatedly rewriting
            # megabytes of prior packets, including during a failed campaign.
            with (out/'observations.jsonl').open('a') as stream:
                stream.write(json.dumps(packet,separators=(',',':'))+'\n')
            return packet
        # Full public actual changed behavior and deep safety are proven on each
        # source BEFORE any measurements; every one of the180 outputs is checked.
        for index in range(180):
            for side in roots:
                run(side,index,'probe','cold',0)
        failures=[]
        for index in range(180):
            for warm in ['cold','warm']:
                for mode in ['alloc','ir']:
                    measured={side:[] for side in roots}
                    for repetition in range(1,4):
                        order=list(roots) if repetition%2 else list(reversed(roots))
                        for side in order:
                            measured[side].append(run(side,index,mode,warm,repetition))
                    key='allocation' if mode=='alloc' else 'instructions'
                    for side in roots:
                        values=[row[key] for row in measured[side]]
                        if not all(value==values[0] for value in values):
                            failures.append({'index':index,'side':side,'window':warm,'mode':mode,'nondeterministic':values})
                    for before in ['base','previous','rejected']:
                        if expected[before][index]!=expected['head'][index]: continue
                        old,new=measured[before][0][key],measured['head'][0][key]
                        regressed=(any(new[field]>old[field] for field in old)) if mode=='alloc' else new>old
                        if regressed:
                            failures.append({'index':index,'id':spec['cases'][index//6]['id'],'window':warm,'mode':mode,'comparison':before+'..head','before':old,'after':new})
                    atomic_json(out/'summary.json',{'state':'measuring','failures':failures,'observations':len(results),'rows':180})
        receipt()
        assert len(results)==9360
        atomic_json(out/'summary.json',{'state':'measurements-complete-custody-pending','failures':failures,'observations':len(results),'rows':180,'instructionWindows':4320})
        return failures
    failures=guarded(campaign,lambda failure:custody_after(records,binaries,manifest,out,failure))
    summary=json.loads((out/'summary.json').read_text())
    summary['state']='complete'
    atomic_json(out/'summary.json',summary)
    assert not failures, f'{len(failures)} complete-pipeline deterministic regressions/nondeterministic observations; retained in summary.json'



if __name__=='__main__':
    if sys.argv[1:]==['--self-test']:
        self_test()
    else:
        try:
            main()
        except BaseException as error:
            if len(sys.argv)>5:
                dest=Path(sys.argv[5])
                if dest.exists():
                    chain=[]
                    cursor=error
                    while cursor is not None and len(chain)<8:
                        chain.append({'type':type(cursor).__name__,'message':str(cursor)})
                        cursor=cursor.__cause__ or cursor.__context__
                    atomic_json(dest/'controller-failure.json',{'exceptions':chain})
            raise
