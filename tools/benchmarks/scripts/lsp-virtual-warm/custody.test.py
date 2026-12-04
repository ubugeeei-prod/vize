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
    root=temporary/'source'
    root.mkdir();subprocess.run(['git','init','-q',str(root)],check=True)
    c.git(root,'config','user.name','Custody control');c.git(root,'config','user.email','custody@example.invalid')
    source=root/'source.rs';original=b'fn clean() {}\n';source.write_bytes(original)
    nested=root/'nested';nested.mkdir();(nested/'unit.rs').write_text('fn nested() {}\n')
    c.git(root,'add','source.rs','nested/unit.rs');c.git(root,'commit','-qm','source control')
    commit=c.git(root,'rev-parse','HEAD').decode().strip();before=c.tracked_receipt(root,commit)
    moved=temporary/'moved-root';root.rename(moved);root.symlink_to(moved,target_is_directory=True)
    try:
        try:c.tracked_receipt(root,commit)
        except AssertionError as error:assert 'physical root' in str(error);count+=1
        else:raise AssertionError('root symlink admitted')
    finally:root.unlink();moved.rename(root)
    stored=temporary/'stored-nested';nested.rename(stored);nested.symlink_to(stored,target_is_directory=True)
    try:
        try:c.tracked_receipt(root,commit)
        except AssertionError as error:assert 'physical parent' in str(error);count+=1
        else:raise AssertionError('parent symlink admitted')
    finally:nested.unlink();stored.rename(nested)
    source.unlink();refuses(lambda:c.tracked_receipt(root,commit));source.write_bytes(original)
    c.git(root,'update-index','--assume-unchanged','source.rs');source.write_bytes(b'fn mixed() {}\n')
    refuses(lambda:c.tracked_receipt(root,commit));source.write_bytes(original);c.git(root,'update-index','--no-assume-unchanged','source.rs')
    (root/'.git/info/exclude').write_text('unknown.tmp\n');unknown=root/'unknown.tmp';unknown.write_text('ignored foreign source')
    refuses(lambda:c.tracked_receipt(root,commit));unknown.unlink()
    c.git(root,'commit','--allow-empty','-qm','mixed head');refuses(lambda:c.tracked_receipt(root,commit));c.git(root,'reset','--hard',commit)
    output=temporary/'evidence';output.mkdir()
    records=[{'role':'source','root':root,'commit':commit,'before':before}]
    images={}
    for role in ['head','base','native']:
        path=temporary/(role+'.elf');data=b'\x7fELF '+role.encode();path.write_bytes(data)
        kept=temporary/(role+'.retained');kept.write_bytes(data)
        images[role]={'paths':[path,kept],'beforeSha256':c.sha(data)}
    manifest={}
    def finish(error):c.finalize(records,images,{},manifest,output,error)
    def rejected_body():raise RuntimeError('build/runtime/parser refusal')
    try:c.guarded(rejected_body,finish)
    except RuntimeError:
        receipt=json.loads((output/'custody-after.json').read_text());assert receipt['state']=='partial' and receipt['campaignFailure']['message']=='build/runtime/parser refusal';count+=1
    else:raise AssertionError('failed body accepted')
    source.write_bytes(b'changed after execution\n');refuses(lambda:c.guarded(lambda:'would accept',finish));source.write_bytes(original)
    images['native']['paths'][1].unlink();refuses(lambda:c.guarded(lambda:'would accept',finish))
    assert len(json.loads((output/'custody-after.json').read_text())['images'])==3
    refuses(lambda:c.guarded(lambda:'would accept',lambda error:c.finalize(records,{}, {},manifest,output,error)))
    package=root/'crates/vize';example=package/'src/main.rs';example.parent.mkdir(parents=True);example.write_text('fn main(){}')
    target=temporary/'target';target.mkdir();exe=target/'ci-opt/vize';exe.parent.mkdir();exe.write_bytes(b'\x7fELF actual artifact control')
    artifact={'reason':'compiler-artifact','package_id':package.as_uri().replace('file:','path+file:')+'#0.474.0','manifest_path':str(package/'Cargo.toml'),'target':{'name':'vize','kind':['bin'],'crate_types':['bin'],'src_path':str(example)},'features':['default','glyph','maestro'],'profile':{'opt_level':'3','debuginfo':0,'debug_assertions':False,'overflow_checks':False,'test':False},'fresh':False,'executable':str(exe)}
    terminal={'reason':'build-finished','success':True}
    assert c.cli_artifact([artifact,terminal],root,target)[0]==exe.resolve()
    variants=[]
    for key,value in [('fresh',True),('features',[]),('package_id',(temporary/'foreign').as_uri().replace('file:','path+file:')+'#0.474.0'),('manifest_path',str(temporary/'foreign/Cargo.toml')),('executable',str(temporary/'missing.elf'))]:variants.append([{**artifact,key:value},terminal])
    variants.extend([[artifact],[artifact,{**terminal,'success':False}],[artifact,artifact,terminal],[{**artifact,'target':{**artifact['target'],'kind':['example']}},terminal],[{**artifact,'target':{**artifact['target'],'src_path':str(root/'foreign.rs')}},terminal],[{**artifact,'profile':{**artifact['profile'],'opt_level':'0'}},terminal],[{**artifact,'profile':{**artifact['profile'],'debuginfo':2}},terminal]])
    for changed in variants:refuses(lambda changed=changed:c.cli_artifact(changed,root,target))
print(f'{count} streaming/status/missing/changed/mixed/finally/artifact custody controls passed')

# Reproduce the first-build interruption state with real source/Git/config
# receipts and real source archives, using the SAME atomic checkpoint helper.
# The long command is a controlled sleeper; no product compilation is claimed.
with tempfile.TemporaryDirectory(prefix='vize-lsp-first-build-custody-') as folder:
    folder=Path(folder)
    repos=[]
    for role in ['driver','head','base']:
        root=folder/role;root.mkdir();subprocess.run(['git','init','-q',str(root)],check=True)
        c.git(root,'config','user.name','Custody control');c.git(root,'config','user.email','custody@example.invalid')
        (root/'Cargo.toml').write_text('[workspace]\nmembers=["crates/vize", "crates/vize_maestro"]\n')
        (root/'Cargo.lock').write_text('version = 4\n')
        for name in ['vize','vize_maestro']:
            package=root/'crates'/name;package.mkdir(parents=True);(package/'Cargo.toml').write_text(f'[package]\nname="{name}"\nversion="0.0.0"\n');(package/'src').mkdir();(package/'src/lib.rs').write_text(f'// {role} {name}\n')
        c.git(root,'add','.');c.git(root,'commit','-qm','real source receipt control')
        repos.append((role,str(root),c.git(root,'rev-parse','HEAD').decode().strip()))
    output=folder/'evidence';output.mkdir()
    long_child='import time; print("first build blocked",flush=True); time.sleep(60)'
    program=f'''
import runpy,sys,os
from pathlib import Path
c=runpy.run_path({str(script)!r},run_name="custody_import")
output=Path({str(output)!r})
manifest={{"custodyAfter":{{"state":"not-reached"}},"scope":"control setup only, no product build"}}
for role,root,commit in {repos!r}:
    receipt=c["tracked_receipt"](Path(root),commit)
    c["atomic_json"](output/(role+"-before.json"),receipt)
    c["checkpoint"](output,manifest,role+"Before",receipt)
c["checkpoint"](output,manifest,"rustc",{{"scope":"local control toolchain marker"}})
c["checkpoint"](output,manifest,"cargo",{{"scope":"local control recipe marker"}})
c["checkpoint"](output,manifest,"buildEnvironment",{{"scope":"control env"}})
c["checkpoint"](output,manifest,"linker",{{"scope":"control linker"}})
for role,root,commit in {repos[1:]!r}:
    c["checkpoint"](output,manifest,role+"Config",c["config_files"](Path(root)))
    target=output.parent/("build-"+role)
    assert not target.exists() and not target.is_symlink()
    targets=manifest.get("targetsBefore",{{}})
    targets[role]={{"path":str(target),"existed":False,"symlink":False}}
    c["checkpoint"](output,manifest,"targetsBefore",targets)
    paths=c["source_archive_paths"](Path(root),commit)
    archive=c["recorded"](output/"raw",role+"-archive",["git","-C",root,"archive","--format=tar.gz",commit,"--",*paths])
    path=output/(role+"-source.tar.gz")
    with path.open("wb") as stream:
        stream.write(archive);stream.flush();os.fsync(stream.fileno())
    c["checkpoint"](output,manifest,role+"Archive",{{"sha256":c["sha"](archive),"path":str(path)}})
c["checkpoint"](output,manifest,"activeBuild",{{"role":"head","scope":"controlled first long command"}})
c["recorded"](output/"raw","first-cargo-build",[{sys.executable!r},"-c",{long_child!r}])
'''
    controller=subprocess.Popen([sys.executable,'-B','-c',program],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    deadline=time.monotonic()+8;child=None
    try:
        while time.monotonic()<deadline:
            status=output/'raw/first-cargo-build.status.json'
            if status.exists():
                receipt=json.loads(status.read_text())
                if receipt['state']=='started' and (output/'raw/first-cargo-build.stdout').read_bytes()==b'first build blocked\n':child=receipt['pid'];break
            if controller.poll() is not None:raise AssertionError(controller.communicate())
            time.sleep(.01)
        assert child is not None
        controller.kill();controller.wait(timeout=5)
        manifest=json.loads((output/'manifest.json').read_text())
        assert manifest['custodyAfter']['state']=='not-reached'
        assert all(key in manifest for key in ['driverBefore','headBefore','baseBefore','rustc','cargo','buildEnvironment','linker','headConfig','baseConfig','headArchive','baseArchive','targetsBefore','activeBuild'])
        assert len(manifest['targetsBefore'])==2 and all(not value['existed'] and not value['symlink'] for value in manifest['targetsBefore'].values())
        for role,root,commit in repos:
            assert json.loads((output/(role+'-before.json')).read_text())['head']==commit
        for role in ['head','base']:
            assert c.sha(Path(manifest[role+'Archive']['path']).read_bytes())==manifest[role+'Archive']['sha256']
        assert json.loads((output/'raw/first-cargo-build.status.json').read_text())['state']=='started'
        count+=1
    finally:
        if controller.poll() is None:controller.kill();controller.wait()
        if child is not None:
            try:os.killpg(child,signal.SIGKILL)
            except ProcessLookupError:pass
print(f'{count} total custody controls, including persisted pre-first-build parent SIGKILL, passed')
