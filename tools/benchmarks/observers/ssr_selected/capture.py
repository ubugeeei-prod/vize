"""Functional source-bound SSR reproduction, with no performance measurements."""
import gzip,hashlib,json,os,pathlib,subprocess,sys,time
ROOT=pathlib.Path(os.environ['GITHUB_WORKSPACE']).resolve()
OUT=pathlib.Path(os.environ['RUNNER_TEMP'])/'ssr-authored-selected'
TARGET=pathlib.Path(os.environ['CARGO_TARGET_DIR']).resolve()
BASE='437353f1b4f454ec78d83c460d8979adddede600'
FIXTURES='tests/_fixtures/differential/compiler/ssr-authored-selected/'
ALLOWED={'.github/workflows/shipped-profile-measure.yml',
 'crates/vize_atelier_ssr/examples/ssr_selected_probe.rs',FIXTURES+'cases.json',
 FIXTURES+'original-oracles.json',FIXTURES+'vue-3.5.35.json.gz',FIXTURES+'vue-3.6.0-rc.17.json.gz',
 'tools/benchmarks/observers/ssr_selected/capture.py','tools/benchmarks/observers/ssr_selected/reference.cjs',
 'tools/benchmarks/observers/ssr_selected/PROTOCOL.md','tools/benchmarks/observers/ssr_selected/contract.py'}
assert not OUT.exists();OUT.mkdir()
manifest={'purpose':'functional public API reproduction; no benchmark or native acceptance credit',
 'base':BASE,'source':os.environ['GITHUB_SHA'],'commands':[],'errors':[],'qualified':False}
def save():
 (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
def sha(data):return hashlib.sha256(data).hexdigest()
def git(*args):return subprocess.check_output(['git','-C',str(ROOT),*args])
def identity(label):
 assert git('rev-parse','HEAD').decode().strip()==manifest['source']
 assert not git('status','--porcelain','--untracked-files=normal')
 changed=set(git('diff','--name-only',BASE,'HEAD').decode().splitlines());assert changed==ALLOWED,changed
 rows=[]
 for entry in git('ls-files','--stage','-z').split(b'\0'):
  if not entry:continue
  meta,name=entry.split(b'\t',1);mode,blob,stage=meta.decode().split();name=name.decode();p=ROOT/name
  assert stage=='0'
  if mode=='160000':rows.append({'path':name,'mode':mode,'blob':blob,'scope':'gitlink, not hydrated or compiled by this observer'});continue
  if mode=='120000':assert p.is_symlink();data=os.readlink(p).encode()
  else:
   assert p.is_file() and not p.is_symlink(),name;data=p.read_bytes()
  assert hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()==blob,name
  rows.append({'path':name,'mode':mode,'blob':blob,'bytes':len(data),'sha256':sha(data)})
 oracle=json.loads((ROOT/(FIXTURES+'original-oracles.json')).read_text());assert oracle['base']==BASE
 for row in oracle['oracles']:
  data=(ROOT/row['file']).read_bytes();assert len(data)==row['bytes'] and sha(data)==row['sha256']
 (OUT/f'source-{label}.json').write_text(json.dumps(rows,indent=2)+'\n')
 return rows
def command(label,args,timeout=720):
 timeout=min(timeout,int(DEADLINE-time.monotonic()-120));assert timeout>0,"overall functional deadline exhausted"
 out=OUT/(label+'.stdout');err=OUT/(label+'.stderr')
 start={'event':'start','label':label,'argv':args,'cwd':str(ROOT),'timeout_seconds':timeout,'time_ns':time.time_ns()}
 with (OUT/'commands.jsonl').open('a') as journal:
  journal.write(json.dumps(start)+'\n');journal.flush();os.fsync(journal.fileno())
 row={**start,'event':'end'}
 try:
  with out.open('xb') as stdout,err.open('xb') as stderr:
   p=subprocess.run(args,cwd=ROOT,stdout=stdout,stderr=stderr,timeout=timeout,check=False)
  row['exit']=p.returncode
 except BaseException as error:row['error']=repr(error);raise
 finally:
  row['time_ns']=time.time_ns()
  for label_path,p in [('stdout',out),('stderr',err)]:
   if p.exists():row[label_path]={'file':p.name,'bytes':p.stat().st_size,'sha256':sha(p.read_bytes())}
  manifest['commands'].append(row);save()
  with (OUT/'commands.jsonl').open('a') as journal:journal.write(json.dumps(row)+'\n');journal.flush();os.fsync(journal.fileno())
 assert row['exit']==0,row
 return out.read_bytes()
def selected(label,data,package,name,kind,features,is_test):
 rows=[json.loads(line)for line in data.splitlines()if line.strip()]
 assert [r for r in rows if r.get('reason')=='build-finished']==[{'reason':'build-finished','success':True}]
 rows=[r for r in rows if r.get('reason')=='compiler-artifact' and r.get('target',{}).get('name')==name and r.get('executable')]
 assert len(rows)==1,rows;r=rows[0];p=pathlib.Path(r['executable'])
 assert r['package_id'].endswith('/crates/'+package+'#0.474.0')
 assert pathlib.Path(r['manifest_path'])==ROOT/'crates'/package/'Cargo.toml'
 assert r['target']['kind']==[kind] and r['target']['crate_types']==['bin']
 assert r['features']==features,r['features']
 assert r['fresh'] is False,'fresh target must compile each selected executable'
 assert r['profile']=={'opt_level':'0','debuginfo':0,'debug_assertions':True,'overflow_checks':True,'test':is_test},r['profile']
 assert p.is_file() and not p.is_symlink() and p.resolve().is_relative_to(TARGET)
 data=p.read_bytes();assert len(data)>=64 and data[:6]==b'\x7fELF\x02\x01'
 assert int.from_bytes(data[18:20],'little')==62,'actual x86-64 ELF required'
 retained=OUT/(label+'.elf')
 with retained.open('xb') as copy:copy.write(data)
 retained.chmod(0o555)
 record={'cargo':r,'file':retained.name,'bytes':len(data),'sha256':sha(data)}
 manifest.setdefault('executables',{})[label]=record;save()
 return r['executable']
def executable_custody():
 for row in manifest.get('executables',{}).values():
  original=pathlib.Path(row['cargo']['executable']);copy=OUT/row['file']
  assert original.is_file() and not original.is_symlink() and original.resolve().is_relative_to(TARGET)
  assert copy.is_file() and not copy.is_symlink()
  for path in [original,copy]:
   data=path.read_bytes();assert len(data)==row['bytes'] and sha(data)==row['sha256'],str(path)
before=None
DEADLINE=time.monotonic()+1800
try:
 assert os.environ['GITHUB_EVENT_NAME']=='workflow_dispatch'
 assert os.environ['RUNNER_OS']=='Linux' and os.environ['RUNNER_ARCH']=='X64'
 assert not TARGET.exists();TARGET.mkdir(parents=True)
 manifest['environment']={k:os.environ.get(k)for k in ['RUSTUP_TOOLCHAIN','CARGO_BUILD_JOBS','CARGO_INCREMENTAL','CARGO_TARGET_DIR','RAYON_NUM_THREADS','RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','RUSTC','RUSTC_WRAPPER','RUSTC_WORKSPACE_WRAPPER','CARGO_BUILD_TARGET']}
 assert os.environ['RUSTUP_TOOLCHAIN']=='1.100.0'
 for key in ['RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','RUSTC','RUSTC_WRAPPER','RUSTC_WORKSPACE_WRAPPER','CARGO_BUILD_TARGET']:
  assert not os.environ.get(key),f'unreviewed build override {key}'
 assert not any(name.startswith('CARGO_PROFILE_')for name in os.environ),'unreviewed profile override'
 manifest['tree']=git('rev-parse','HEAD^{tree}').decode().strip();save();before=identity('before')
 cases_data=json.loads((ROOT/(FIXTURES+'cases.json')).read_text())
 for version in ['3.5.35','3.6.0-rc.17']:
  data=gzip.decompress((ROOT/(FIXTURES+f'vue-{version}.json.gz')).read_bytes());reference=json.loads(data)
  assert reference['version']==version
  assert [(r['id'],r['source'])for r in reference['rows']]==[(r['id'],r['source'])for r in cases_data]
  fields=['ast','code','preamble','map']+(['helpers']if version=='3.6.0-rc.17'else[])
  assert all(r['publicFields']==fields and not r['errors']for r in reference['rows'])
  (OUT/f'vue-{version}-complete-packets.json').write_bytes(data)
 command('rustc-version',['rustc','--version','--verbose']);command('cargo-version',['cargo','--version']);command('host',['uname','-a'])
 raw=command('build-probe',['cargo','build','--locked','--profile','ci','-p','vize_atelier_ssr','--features','legacy-differential','--example','ssr_selected_probe','--message-format=json'])
 probe=selected('probe',raw,'vize_atelier_ssr','ssr_selected_probe','example',['default','legacy-differential'],False)
 raw=command('build-history',['cargo','test','--locked','--profile','ci','-p','vize_atelier_sfc','--test','compile_history','--no-run','--message-format=json'])
 history=selected('history',raw,'vize_atelier_sfc','compile_history','test',['default','native'],True)
 executable_custody()
 command('original-history',[history,'full_current_compile_results','--exact','--nocapture','--test-threads=1'],300)
 cases=str(ROOT/(FIXTURES+'cases.json'))
 executable_custody()
 first=command('first-observation',[probe,cases],300)
 executable_custody()
 repeat=command('repeat-observation',[probe,cases],300)
 assert first==repeat,'whole public Result/lane packets must repeat exactly'
 observed=[json.loads(line)for line in first.splitlines()if line.strip()];planned=json.loads(pathlib.Path(cases).read_text())
 assert [(r['id'],r['source'])for r in observed]==[(r['id'],r['source'])for r in planned]
 for row in observed:
  assert set(row)=={'id','source','options','optionsDebug','lane','selected','legacy'}
  assert isinstance(row['lane'],list) and all(isinstance(lane,str)for lane in row['lane'])
  for arm in ['selected','legacy']:assert set(row[arm])=={'code','preamble','map','diagnostics'}
 manifest['case_count']=len(observed);manifest['phase']='complete-functional-reproduction'
except BaseException as error:
 manifest['errors'].append(repr(error));manifest['phase']='failed'
finally:
 try:
  after=identity('finally')
  if before is not None:assert before==after
  executable_custody()
 except BaseException as error:manifest['errors'].append('finally: '+repr(error));manifest['phase']='failed'
 save()
if manifest['errors']:sys.exit(1)
