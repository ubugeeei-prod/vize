import hashlib,json,os,pathlib,shutil,subprocess
root=pathlib.Path(os.environ['RUNNER_TEMP'])/'readset-pair';root.mkdir()
driver=pathlib.Path(os.environ['VIZE_CI_FILES']);harness=(driver/'readset-benchmark.rs').read_bytes()
source_path='crates/vize_canon/src/corsa_bridge/vue_dependencies_alias/context/cache/fingerprint.rs'
base='c9243c43b269498e3967db37b259b36e0e91292f';head='3a357f104aa467f46726a6e7590325007d6f3aa6'
identity={'base':base,'head':head,'harnessSha256':hashlib.sha256(harness).hexdigest(),'scope':'Optimized actual private methods; thread CPU and monotonic wall within hot regions. Not end-to-end LSP speed. All cases return true, including every recorded call.','binaries':[]}
identity['corpusRoot']=str(root/'corpus')
identity['facts']={name:subprocess.check_output(args,text=True).strip() for name,args in {
 'rustc':['rustc','-Vv'],'cargo':['cargo','-Vv'],'kernel':['uname','-a'],
 'libc':['getconf','GNU_LIBC_VERSION'],'clockTicks':['getconf','CLK_TCK'],
 'pageBytes':['getconf','PAGESIZE'],'cpu':['lscpu','--json']}.items()}
assert identity['facts']['rustc'].startswith('rustc 1.100.0 ')
identity['runtimeCpu']=0
(root/'identity.json').write_text(json.dumps(identity,indent=2)+'\n')
for sha in [base,head]: subprocess.run(['git','fetch','--no-tags','origin',sha],check=True)
os.environ['SOURCE_DATE_EPOCH']=subprocess.check_output(['git','show','-s','--format=%ct',base],text=True).strip()
os.environ['CARGO_TARGET_DIR']=str(pathlib.Path.cwd()/'target')
os.environ['READSET_CORPUS_ROOT']=str(root/'corpus');(root/'corpus').mkdir()
for label,sha in [('head',head),('base',base)]:
 checkout=root/label;subprocess.run(['git','worktree','add','--detach',str(checkout),sha],check=True)
 original=(checkout/source_path).read_bytes()
 target=checkout/source_path;extra=b'\n#[cfg(test)]\n#[path = "fingerprint/readset-benchmark.rs"]\nmod readset_benchmark;\n'
 target.write_bytes(original+extra);assert target.read_bytes()[:-len(extra)]==original
 destination=target.parent/'fingerprint/readset-benchmark.rs';destination.parent.mkdir(exist_ok=True);destination.write_bytes(harness)
 build=root/(label+'-build.jsonl')
 with build.open('wb') as log:subprocess.run(['cargo','test','--profile','ci-opt','-p','vize_canon','--lib','--no-run','--message-format=json'],cwd=checkout,stdout=log,check=True)
 artifacts=[json.loads(line) for line in build.read_text().splitlines() if line.startswith('{')]
 executables=[a['executable'] for a in artifacts if a.get('reason')=='compiler-artifact' and a.get('executable') and a.get('target',{}).get('name')=='vize_canon'];assert len(executables)==1
 binary=root/(label+'-tests');shutil.copy2(executables[0],binary)
 identity['binaries'].append({'side':label,'source':sha,'imageSha256':hashlib.sha256(binary.read_bytes()).hexdigest(),'originalImplementationSha256':hashlib.sha256(original).hexdigest(),'onlyAppendAndHarnessInjection':True})
 (root/'identity.json').write_text(json.dumps(identity,indent=2)+'\n')
 subprocess.run(['git','diff','--stat'],cwd=checkout,check=True)
for pair in range(3):
 for label in (['base','head'] if pair%2==0 else ['head','base']):
  binary=root/(label+'-tests');assert hashlib.sha256(binary.read_bytes()).hexdigest()==next(a['imageSha256'] for a in identity['binaries'] if a['side']==label)
  with (root/f'{pair}-{label}.stdout').open('wb') as out,(root/f'{pair}-{label}.stderr').open('wb') as err:
   subprocess.run(['taskset','-c','0',str(binary),'readset_benchmark::benchmark_overlay_readsets','--ignored','--nocapture','--test-threads=1'],stdout=out,stderr=err,check=True)
  rows=[json.loads(line.split('READSET ',1)[1]) for line in (root/f'{pair}-{label}.stdout').read_text().splitlines() if 'READSET ' in line]
  assert len(rows)==31 and len([r for r in rows if r['kind']=='sample' and r['correct']==1000])==30
  (root/f'{pair}-{label}.json').write_text(json.dumps(rows,indent=2)+'\n')
for label in ['base','head']:
 subprocess.run(['git','worktree','remove','--force',str(root/label)],check=True)
 (root/(label+'-tests')).unlink()
print(json.dumps({'root':str(root),'pairedFreshProcesses':3,'samples':180,'allCorrectCalls':180000}))
