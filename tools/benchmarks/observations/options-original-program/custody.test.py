"""Real custody and interrupted-stream controls; no product or timing run."""
import sys
sys.dont_write_bytecode=True
from pathlib import Path
import copy
import importlib.util
import json
import os
import signal
import subprocess
import tempfile
import time
import shutil
import hashlib
import tarfile

script=Path(__file__).with_name('observe.py')
spec=importlib.util.spec_from_file_location('warm_custody',script)
c=importlib.util.module_from_spec(spec)
spec.loader.exec_module(c)
count=0

def refuses(routine):
    global count
    try:routine()
    except (AssertionError,subprocess.TimeoutExpired):
        count+=1
        return
    raise AssertionError('invalid or incomplete custody admitted')

with tempfile.TemporaryDirectory(prefix='vize-lsp-warm-custody-') as temporary:
    temporary=Path(temporary)
    raw=temporary/'raw'
    c.recorded(raw,'positive',[sys.executable,'-c','print("complete")'])
    assert (raw/'positive.stdout').read_text()=='complete\n'
    assert json.loads((raw/'positive.status.json').read_text())['returncode']==0
    refuses(lambda:c.recorded(raw,'positive',[sys.executable,'-c','print("overwrite")']))
    refuses(lambda:c.recorded(raw,'nonzero',[sys.executable,'-c','import sys; print("partial",flush=True); sys.exit(7)']))
    assert json.loads((raw/'nonzero.status.json').read_text())['returncode']==7
    refuses(lambda:c.recorded(raw,'signal',[sys.executable,'-c','import os,signal; os.kill(os.getpid(),signal.SIGTERM)']))
    assert json.loads((raw/'signal.status.json').read_text())['signal']==signal.SIGTERM
    refuses(lambda:c.recorded(raw,'timeout',[sys.executable,'-c','import time; print("partial timeout",flush=True); time.sleep(60)'],timeout=1.0))
    assert (raw/'timeout.stdout').read_text()=='partial timeout\n'
    assert json.loads((raw/'timeout.status.json').read_text())['state']=='timed-out'
    # Kill the recorder itself after a started child has flushed output. The
    # child writes to the raw file directly; the interrupted status stays open.
    program=(f'import runpy; from pathlib import Path; n=runpy.run_path({str(script)!r},run_name="custody_import"); '
             f'n["recorded"](Path({str(raw)!r}),"hardkill",[{sys.executable!r},"-c","import time; print(12345,flush=True); time.sleep(60)"])')
    controller=subprocess.Popen([sys.executable,'-B','-c',program],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    deadline=time.monotonic()+5
    child=None
    try:
        while time.monotonic()<deadline:
            status=raw/'hardkill.status.json'
            if status.exists():
                receipt=json.loads(status.read_text())
                if receipt['state']=='started' and (raw/'hardkill.stdout').read_bytes()==b'12345\n':
                    child=receipt['pid'];break
            time.sleep(.01)
        assert child is not None
        controller.kill();controller.wait(timeout=5)
        assert controller.returncode==-signal.SIGKILL
        assert (raw/'hardkill.stdout').read_bytes()==b'12345\n'
        assert json.loads((raw/'hardkill.status.json').read_text())['state']=='started'
        count+=1
    finally:
        if controller.poll() is None:controller.kill();controller.wait()
        if child is not None:
            try:os.killpg(child,signal.SIGKILL)
            except ProcessLookupError:pass
    # A failed spawn keeps an explicit state and never becomes a completion.
    try:c.recorded(raw,'failed-start',[str(temporary/'no-such-command')])
    except FileNotFoundError:pass
    else:raise AssertionError('missing child executable admitted')
    assert json.loads((raw/'failed-start.status.json').read_text())['state']=='failed-start'
    count+=1
    kept=Path(os.environ['VIZE_OPTIONS_CUSTODY_CONTROL_EVIDENCE']).resolve()
    assert not kept.exists() and not kept.is_symlink()
    kept.mkdir(parents=True)
    shutil.copytree(raw,kept/'streaming')
    # Use the production four-source prepare and build-entry helpers, then kill
    # the controller during the first long build. No compiler or product runs.
    source_root=temporary/'before-first-build'
    source_root.mkdir()
    roots={}
    commits={}
    packages=['crates/vize','crates/vize_maestro','crates/vize_atelier_sfc','davinci/vize_l2','upstream/forks/oxc_parser','tools/benchmarks/crates/davinci_harness']
    for side in c.SIDES:
        checkout=source_root/side
        checkout.mkdir()
        subprocess.run(['git','init','-q',str(checkout)],check=True)
        c.git(checkout,'config','user.name','Custody control')
        c.git(checkout,'config','user.email','custody@example.invalid')
        (checkout/'Cargo.toml').write_text('[workspace]\n')
        (checkout/'Cargo.lock').write_text('control-lock\n')
        (checkout/'source.rs').write_text('fn '+side+'() {}\n')
        for package in packages:
            location=checkout/package
            location.mkdir(parents=True)
            (location/'Cargo.toml').write_text('[package]\nname="control"\nversion="0.1.0"\n')
        c.git(checkout,'add','.')
        c.git(checkout,'commit','-qm','original '+side+' control')
        roots[side]=str(checkout)
        commits[side]=c.git(checkout,'rev-parse','HEAD').decode().strip()
    driver_root=source_root/'driver'
    driver_root.mkdir()
    subprocess.run(['git','init','-q',str(driver_root)],check=True)
    c.git(driver_root,'config','user.name','Custody control')
    c.git(driver_root,'config','user.email','custody@example.invalid')
    (driver_root/'observe.py').write_bytes(script.read_bytes())
    c.git(driver_root,'add','observe.py')
    c.git(driver_root,'commit','-qm','exact control driver')
    driver_commit=c.git(driver_root,'rev-parse','HEAD').decode().strip()
    out=source_root/'evidence'
    out.mkdir()
    spec=source_root/'invocation.json'
    spec.write_text(json.dumps({'roots':roots,'commits':commits,'out':str(out),'driverRoot':str(driver_root),'driverCommit':driver_commit}))
    program="""import runpy,json,sys
from pathlib import Path
n=runpy.run_path(sys.argv[1],run_name='custody_import')
spec=json.loads(Path(sys.argv[2]).read_text())
roots={side:Path(root) for side,root in spec['roots'].items()}
out=Path(spec['out'])
records=[{'role':side,'root':root,'commit':spec['commits'][side],'sparse':False,'overlays':{},'before':n['tracked_receipt'](root,spec['commits'][side])} for side,root in roots.items()]
manifest={'schema':'first-build-parent-kill-control-only','sources':[],'binaries':{},'custodyAfter':{'state':'not-reached'}}
n['checkpoint'](out,manifest,'custodyBefore',{record['role']:record['before'] for record in records})
n['checkpoint'](out,manifest,'driverBefore',n['tracked_receipt'](Path(spec['driverRoot']),spec['driverCommit']))
n['checkpoint'](out,manifest,'toolchainBefore',{'controlOnly':True,'python':sys.version})
def command(label,argv,cwd=None,env=None,timeout=7200):return n['recorded'](out/'raw',label,argv,cwd,env,timeout)
n['archive_driver'](Path(spec['driverRoot']),spec['driverCommit'],['observe.py'],out,manifest,command)
n['prepare_sources'](roots,spec['commits'],Path(sys.argv[1]).parent,out,manifest,records,['source.rs'],command)
n['execute_build']('base',[sys.executable,'-c','import time; print("first-long-build-control",flush=True); time.sleep(60)'],roots['base'],{},out,manifest,command)
"""
    controller=subprocess.Popen([sys.executable,'-B','-c',program,str(script),str(spec)],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    deadline=time.monotonic()+20
    child=None
    try:
        while time.monotonic()<deadline:
            status=out/'raw/base-build.status.json'
            if status.exists():
                receipt=json.loads(status.read_text())
                if receipt['state']=='started' and (out/'raw/base-build.stdout').read_bytes()==b'first-long-build-control\n':
                    child=receipt['pid'];break
            if controller.poll() is not None:
                raise AssertionError(controller.communicate()[1].decode())
            time.sleep(.01)
        assert child is not None
        controller.kill();controller.wait(timeout=5)
        assert controller.returncode==-signal.SIGKILL
        manifest=json.loads((out/'manifest.json').read_text())
        assert manifest['custodyAfter']=={'state':'not-reached'}
        assert manifest['toolchainBefore']['controlOnly'] is True and 'driverBefore' in manifest
        assert manifest['activeBuild']['side']=='base'
        assert manifest['driverBefore']==c.tracked_receipt(driver_root,driver_commit)
        driver_archive=out/'source-closure-driver.tar.gz'
        assert manifest['driverSourceArchive']['sha256']==c.sha(driver_archive.read_bytes())
        with tarfile.open(driver_archive) as tar:assert tar.extractfile('observe.py').read()==script.read_bytes()
        assert set(manifest['sourceArchives'])==set(c.SIDES)==set(manifest['custodyBefore'])==set(manifest['targetsBefore'])
        assert len(manifest['configurationsBefore'])==4
        assert manifest['lockSha256']==c.sha(b'control-lock\n')
        assert (out/'Cargo.lock').read_bytes()==b'control-lock\n'
        for side in c.SIDES:
            archive=out/('source-closure-'+side+'.tar.gz')
            record=manifest['sourceArchives'][side]
            assert record['retainedBeforeFirstBuild'] is True and record['gitCommit']==commits[side]
            assert c.sha(archive.read_bytes())==record['sha256']
            assert manifest['custodyBefore'][side]==c.tracked_receipt(Path(roots[side]),commits[side])
            assert manifest['targetsBefore'][side]['existed'] is False
            assert not Path(manifest['targetsBefore'][side]['path']).exists()
            with tarfile.open(archive) as tar:
                assert tar.extractfile('Cargo.lock').read()==b'control-lock\n'
                assert all(tar.getmember(package+'/Cargo.toml').isfile() for package in packages)
        assert json.loads((out/'raw/base-build.status.json').read_text())['state']=='started'
        assert (out/'raw/base-build.stdout').read_bytes()==b'first-long-build-control\n'
        assert not (out/'summary.json').exists()
        count+=1
        shutil.copytree(source_root,kept/'first-build-parent-kill')
        (kept/'result.json').write_text(json.dumps({'controls':count,'controllerReturncode':controller.returncode,'firstBuildState':'started','afterState':'not-reached','beforeSourceArchives':4,'nativeProductExecutions':0},indent=2)+'\n')
    finally:
        if controller.poll() is None:controller.kill();controller.wait()
        if child is not None:
            try:os.killpg(child,signal.SIGKILL)
            except ProcessLookupError:pass
print(f'{count} streaming/status/failed-spawn/first-build-parent-SIGKILL controls passed; raw receipts retained')
