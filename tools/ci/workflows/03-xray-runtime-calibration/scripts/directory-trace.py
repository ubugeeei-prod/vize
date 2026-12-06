import hashlib,json,os,pathlib,shutil,subprocess,statistics
root=pathlib.Path(os.environ['RUNNER_TEMP'])/'directory-pair';root.mkdir();root=root.resolve()
driver=pathlib.Path(os.environ['VIZE_CI_FILES']);harness=(driver/'directory-benchmark.rs').read_bytes()
base='03b2e11bd547b14c7a75c51ad3cdf0cbb2c3af65';head='41398fd5c948b4a0293d80ad3a668ddd86c1ce99'
source='crates/vize_atelier_sfc/src/script/context/source_snapshot.rs'
corpus=root/'corpus';corpus.mkdir();identity={'base':base,'head':head,'driver':os.environ['GITHUB_SHA'],'replica':os.environ['DIRECTORY_REPLICA'],'paddingDirectoryEntriesExcludeTenFixtureFiles':True,'harnessSha256':hashlib.sha256(harness).hexdigest(),'images':[],'scope':'Actual private probes, actual descriptor type worlds, and fixed-work standalone Rust CLI lint; no whole-LSP or npm-launcher speed claim','facts':{k:subprocess.check_output(v,text=True).strip() for k,v in {'rustc':['rustc','-Vv'],'kernel':['uname','-a'],'libc':['getconf','GNU_LIBC_VERSION'],'cpu':['lscpu','--json'],'clockTicks':['getconf','CLK_TCK'],'pageBytes':['getconf','PAGESIZE'],'cc':['cc','--version']}.items()}}
def save(): (root/'identity.json').write_text(json.dumps(identity,indent=2)+'\n')
save();assert identity['facts']['rustc'].startswith('rustc 1.100.0 ')
for entries in [16,256,2000,4000,4096,10000]:
 p=corpus/f'entries-{entries}';p.mkdir()
 for i in range(entries):
  name=f'Pad{i:05}.ts';name=name.ljust(128,'x') if entries==2000 else name
  (p/name).write_text('export type Pad = string;\n')
 (p/'Host.vue').write_text('<script setup lang="ts">type Props={message:string;count:number};defineProps<Props>();</script>')
 (p/'Peer.vue').write_text('<template><div/></template>')
 for i in range(8):(p/f'types{i}.ts').write_text(f'export interface P{i} {{ p{i}: string }}\n')
identity['directoryMetadata']=[{'paddingEntries':n,'entryCount':len(list((corpus/f'entries-{n}').iterdir())),'stSize':(corpus/f'entries-{n}').stat().st_size,'stBlocks':(corpus/f'entries-{n}').stat().st_blocks,'filesystem':subprocess.check_output(['stat','-f','-c','%T:%S',str(corpus/f'entries-{n}')],text=True).strip(),'paddingFilenameBytes':128 if n==2000 else 11} for n in [16,256,2000,4000,4096,10000]];save()
for count in [1000,10000]:
 p=corpus/f'lint-{count}';p.mkdir()
 for i in range(count):
  marker='{{ directoryProbeMissing }}' if i in [0,count-1] else ''
  (p/f'Component{i:05}.vue').write_text('<script setup lang="ts">type Props={message:string;count:number};const p=defineProps<Props>();</script><template><div>{{p.message}}'+marker+'</div></template>\n')
manifest=[{'path':str(p.relative_to(corpus)),'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(corpus.rglob('*')) if p.is_file()];(root/'input-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n');identity['inputManifestSha256']=hashlib.sha256((root/'input-manifest.json').read_bytes()).hexdigest();save()
for sha in [base,head]:subprocess.run(['git','fetch','--no-tags','origin',sha],check=True)
env=dict(os.environ,SOURCE_DATE_EPOCH=subprocess.check_output(['git','show','-s','--format=%ct',base],text=True).strip(),DIRECTORY_CORPUS_ROOT=str(corpus),RUST_MIN_STACK='16777216',RAYON_NUM_THREADS='1',GOMAXPROCS='1',NO_COLOR='1')
observer=root/'command-rusage';subprocess.run(['cc','-O2','-std=c11','-Wall','-Wextra','-Werror',str(driver/'command-rusage.c'),'-o',str(observer)],check=True)
shutil.copy2(driver/'command-rusage.c',root/'command-rusage.c');(root/'directory-benchmark.rs').write_bytes(harness);identity['observerSourceSha256']=hashlib.sha256((driver/'command-rusage.c').read_bytes()).hexdigest();identity['observerImageSha256']=hashlib.sha256(observer.read_bytes()).hexdigest();save()
def observed(label,cmd):
 paths=[root/(label+x) for x in ['.json','.stdout','.stderr']]
 (root/(label+'.command.json')).write_text(json.dumps({'argv':cmd,'cwd':str(corpus),'affinity':'0','RAYON_NUM_THREADS':'1','GOMAXPROCS':'1'},indent=2)+'\n')
 r=subprocess.run(['taskset','-c','0',str(observer),*[str(p) for p in paths],'--',*cmd],env=env,cwd=corpus,timeout=300)
 d=json.loads(paths[0].read_text());assert d['exitCode']==r.returncode and d['signal']==0;return d,paths[1].read_bytes(),paths[2].read_bytes()
busy,_,_=observed('control-cpu',[str(observer),'--control-cpu']);blocked,_,_=observed('control-sleep',[str(observer),'--control-sleep']);memory,_,_=observed('control-memory',[str(observer),'--control-memory']);assert busy['userCpuUs']+busy['systemCpuUs']>=18000 and blocked['wallNs']>=18000000 and blocked['userCpuUs']+blocked['systemCpuUs']<7000 and memory['maxRssKiB']>=7000
images={}
for label,sha in [('base',base),('head',head)]:
 checkout=root/label;subprocess.run(['git','worktree','add','--detach',str(checkout),sha],check=True);os.symlink(pathlib.Path.cwd()/'node_modules',checkout/'node_modules',target_is_directory=True)
 original=(checkout/source).read_bytes();extra=b'\n#[cfg(test)]\n#[path = "source_snapshot/directory-benchmark.rs"]\nmod directory_benchmark;\n';(checkout/source).write_bytes(original+extra);(checkout/source).with_name('source_snapshot').joinpath('directory-benchmark.rs').write_bytes(harness)
 build_env=dict(env,CARGO_TARGET_DIR=str(pathlib.Path.cwd()/'target'/('directory-'+label)))
 for command,package,target in [('test','vize_atelier_sfc','vize_atelier_sfc')]:
  args=['cargo',command,'--locked','--profile','ci-opt','-p',package,'--message-format=json']+(['--lib','--no-run'] if command=='test' else [])
  log=root/f'{label}-{command}-build.jsonl'
  with log.open('wb') as f:subprocess.run(args,cwd=checkout,env=build_env,stdout=f,check=True)
  records=[json.loads(line) for line in log.read_text().splitlines() if line.startswith('{')];artifacts=[a for a in records if a.get('reason')=='compiler-artifact' and a.get('executable') and a['target']['name']==target];assert len(artifacts)==1
  a=artifacts[0];assert 'profiling' not in a['features'] and 'micro-profiling' not in a['features'];binary=root/f'{label}-{target}';shutil.copy2(a['executable'],binary);images[(label,command)]=binary;identity['images'].append({'side':label,'source':sha,'kind':command,'sha256':hashlib.sha256(binary.read_bytes()).hexdigest(),'cargoArtifact':a,'separateTargetDirectory':build_env['CARGO_TARGET_DIR'],'sourceOriginalSha256':hashlib.sha256(original).hexdigest(),'harnessAppendOnly':True});save()
 (root/f'{label}-directory-index.rs').write_bytes((checkout/'crates/vize_atelier_sfc/src/script/context/source_snapshot/directory_index.rs').read_bytes())

identity['scope']='Instrumented syscall counts and hardware-counter capability; never compare traced elapsed time to normal timings'
identity['profiles']=[];save()
packets={}
for entries,imports in [(16,0),(256,8),(2000,8),(4000,8),(4096,8),(10000,8)]:
 for side in ['base','head']:
  label=f'trace-{entries}-{imports}-{side}';trace=root/(label+'.strace.txt')
  argv=['strace','-f','-c','-o',str(trace),'taskset','-c','0',str(images[(side,'test')]),'directory_benchmark::trace_actual_world_queries','--ignored','--nocapture','--test-threads=1']
  trace_env=dict(env,DIRECTORY_TRACE_ENTRIES=str(entries),DIRECTORY_TRACE_IMPORTS=str(imports))
  r=subprocess.run(argv,env=trace_env,cwd=corpus,capture_output=True,timeout=180)
  (root/(label+'.stdout')).write_bytes(r.stdout);(root/(label+'.stderr')).write_bytes(r.stderr)
  assert r.returncode==0,r.stderr.decode(errors='replace')
  packet,=[json.loads(line.split('DIRTRACE ',1)[1]) for line in r.stdout.decode().splitlines() if 'DIRTRACE ' in line]
  key=(entries,imports);assert key not in packets or packet==packets[key];packets[key]=packet
  identity['profiles'].append({'entries':entries,'imports':imports,'side':side,'argv':argv,'exitCode':r.returncode,'packet':packet,'straceSha256':hashlib.sha256(trace.read_bytes()).hexdigest()});save()
perf=shutil.which('perf')
if perf:
 probe=subprocess.run([perf,'--version'],capture_output=True,text=True)
 if probe.returncode:
  installed=sorted(pathlib.Path('/usr/lib/linux-tools').glob('*/perf'))
  if installed:perf=str(installed[-1])
identity['perfCommand']=perf
identity['hardwareCounters']=[];identity['perfEnvironment']={'perfEventParanoid':pathlib.Path('/proc/sys/kernel/perf_event_paranoid').read_text().strip(),'eventSources':sorted(p.name for p in pathlib.Path('/sys/bus/event_source/devices').iterdir())};save()
def read_counts(text):
 result={}
 for line in text.splitlines():
  fields=line.split(',')
  if len(fields)>=3 and fields[0].replace('.','',1).isdigit():result[fields[2]]=float(fields[0])
 return result
hardware_controls=[]
for control in ['cpu','sleep']:
 output=root/f'perf-control-{control}.counters.txt'
 argv=[perf,'stat','-x,','--no-big-num','-o',str(output),'-e','task-clock,cycles,instructions,branches,branch-misses,cache-misses','--',str(observer),'--control-'+control] if perf else []
 r=subprocess.run(argv,cwd=corpus,env=env,capture_output=True,timeout=60) if perf else None
 (root/f'perf-control-{control}.stdout').write_bytes(r.stdout if r else b'');(root/f'perf-control-{control}.stderr').write_bytes(r.stderr if r else b'')
 text=output.read_text() if output.exists() else ''
 hardware_controls.append({'control':control,'argv':argv,'exitCode':r.returncode if r else None,'counts':read_counts(text),'raw':text})
identity['hardwareControls']=hardware_controls
busy=hardware_controls[0]['counts'];sleep=hardware_controls[1]['counts']
get=lambda d,key:next((v for k,v in d.items() if k.split(':')[0]==key),0)
identity['hardwareCounterQualification']={'qualified':get(busy,'cycles')>1000000 and get(busy,'instructions')>100000 and get(busy,'cycles')>5*get(sleep,'cycles'),'rule':'20ms known busy control must exceed 1M cycles, 100k instructions and five times the sleep cycles; a successful perf exit is insufficient'};save()
for side in ['base','head']:
 label=f'perf-{side}';output=root/(label+'.counters.txt')
 if not perf:
  identity['hardwareCounters'].append({'side':side,'available':False,'reason':'perf binary unavailable'});save();continue
 argv=[perf,'stat','-x,','--no-big-num','-o',str(output),'-e','task-clock,cycles,instructions,branches,branch-misses,cache-misses','--','taskset','-c','0',str(images[(side,'test')]),'directory_benchmark::trace_actual_world_queries','--ignored','--nocapture','--test-threads=1']
 r=subprocess.run(argv,env=dict(env,DIRECTORY_TRACE_ENTRIES='10000',DIRECTORY_TRACE_IMPORTS='8'),cwd=corpus,capture_output=True,timeout=180)
 (root/(label+'.stdout')).write_bytes(r.stdout);(root/(label+'.stderr')).write_bytes(r.stderr)
 if r.returncode==0:
  packet,=[json.loads(line.split('DIRTRACE ',1)[1]) for line in r.stdout.decode().splitlines() if 'DIRTRACE ' in line];assert packet==packets[(10000,8)]
 identity['hardwareCounters'].append({'side':side,'exitCode':r.returncode,'argv':argv,'counterFile':output.name,'counterText':output.read_text() if output.exists() else None,'stderr':r.stderr.decode(errors='replace')});save()
# Additional instrumented observations, never normal timing samples or physical
# hardware event counts. Entire commands include loader, libc, Rust and tests.
identity['callgrindVersion']=subprocess.check_output(['valgrind','--version'],text=True).strip()
identity['callgrindProfiles']=[]
identity['kernelReportedCpu0CacheLayout']=[]
for cache in sorted(pathlib.Path('/sys/devices/system/cpu/cpu0/cache').glob('index*')):
 record={'index':cache.name}
 for field in ['level','type','size','coherency_line_size','ways_of_associativity','number_of_sets','shared_cpu_list']:
  path=cache/field
  if path.exists():record[field]=path.read_text().strip()
 identity['kernelReportedCpu0CacheLayout'].append(record)
save()
for entries in [256,4000,4096,10000]:
 for side in ['base','head']:
  label=f'callgrind-{entries}-8-{side}';output=root/(label+'.callgrind.txt')
  argv=['taskset','-c','0','valgrind','--tool=callgrind','--cache-sim=no','--branch-sim=yes','--error-exitcode=91','--callgrind-out-file='+str(output),str(images[(side,'test')]),'directory_benchmark::trace_actual_world_queries','--ignored','--nocapture','--test-threads=1']
  r=subprocess.run(argv,env=dict(env,DIRECTORY_TRACE_ENTRIES=str(entries),DIRECTORY_TRACE_IMPORTS='8'),cwd=corpus,capture_output=True,timeout=240)
  (root/(label+'.stdout')).write_bytes(r.stdout);(root/(label+'.stderr')).write_bytes(r.stderr)
  assert r.returncode==0,r.stderr.decode(errors='replace')
  packet,=[json.loads(line.split('DIRTRACE ',1)[1]) for line in r.stdout.decode().splitlines() if 'DIRTRACE ' in line]
  assert packet==packets[(entries,8)]
  raw=output.read_text();assert 'vize_atelier_sfc' in raw and 'libc.so' in raw;events=[line.split()[1:] for line in raw.splitlines() if line.startswith('events:')];summary=[line.split()[1:] for line in raw.splitlines() if line.startswith('summary:')]
  assert len(events)==len(summary)==1 and len(events[0])==len(summary[0])
  counts=dict(zip(events[0],map(int,summary[0])));assert counts['Ir']>100000
  annotation=subprocess.run(['callgrind_annotate','--inclusive=yes','--threshold=100',str(output)],capture_output=True,timeout=120)
  (root/(label+'.annotate.txt')).write_bytes(annotation.stdout);(root/(label+'.annotate.stderr')).write_bytes(annotation.stderr);assert annotation.returncode==0
  identity['callgrindProfiles'].append({'entries':entries,'imports':8,'side':side,'argv':argv,'exitCode':r.returncode,'packet':packet,'events':counts,'rawSha256':hashlib.sha256(output.read_bytes()).hexdigest(),'annotationSha256':hashlib.sha256(annotation.stdout).hexdigest(),'scope':'Whole-process simulated guest instruction and branch counts. No physical cycles, hardware branch misses, cache misses or normal elapsed-time claim.'});save()

identity['complete']=True;save();print(json.dumps({'complete':True,'profiles':len(identity['profiles']),'hardwareCounters':identity['hardwareCounters']}))
