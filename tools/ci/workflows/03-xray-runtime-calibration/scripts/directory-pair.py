import hashlib,json,os,pathlib,shutil,subprocess,statistics
root=pathlib.Path(os.environ['RUNNER_TEMP'])/'directory-pair';root.mkdir();root=root.resolve()
driver=pathlib.Path(os.environ['VIZE_CI_FILES']);harness=(driver/'directory-benchmark.rs').read_bytes()
base='03b2e11bd547b14c7a75c51ad3cdf0cbb2c3af65';head='1bdae18d5bf1a90e1c8e1395743765e11e45eb12'
source='crates/vize_atelier_sfc/src/script/context/source_snapshot.rs'
corpus=root/'corpus';corpus.mkdir();identity={'base':base,'head':head,'driver':os.environ['GITHUB_SHA'],'replica':os.environ['DIRECTORY_REPLICA'],'paddingDirectoryEntriesExcludeTenFixtureFiles':True,'harnessSha256':hashlib.sha256(harness).hexdigest(),'images':[],'scope':'Actual private probes, actual descriptor type worlds, and fixed-work standalone Rust CLI lint; no whole-LSP or npm-launcher speed claim','facts':{k:subprocess.check_output(v,text=True).strip() for k,v in {'rustc':['rustc','-Vv'],'kernel':['uname','-a'],'libc':['getconf','GNU_LIBC_VERSION'],'cpu':['lscpu','--json'],'clockTicks':['getconf','CLK_TCK'],'pageBytes':['getconf','PAGESIZE'],'cc':['cc','--version']}.items()}}
def save(): (root/'identity.json').write_text(json.dumps(identity,indent=2)+'\n')
identity['facts']['libcPackages']=subprocess.check_output(['dpkg-query','-W','-f=${binary:Package}=${Version}\n','libc6','libc-bin'],text=True).strip()
identity['cargoBuildRecipe']={'profile':'release','target':'x86_64-unknown-linux-gnu','package':'vize','locked':True,'lto':'fat','codegenUnits':1,'cliLinker':'cargo-zigbuild, Zig 0.15.1, repository GNU glibc floor; test binary uses the host linker','note':'Source-version pair using the exact GNU release CLI recipe and unchanged Cargo release profile; these are not published release assets.'}
identity['facts']['clocksource']=pathlib.Path('/sys/devices/system/clocksource/clocksource0/current_clocksource').read_text().strip()
save();assert identity['facts']['rustc'].startswith('rustc 1.100.0 ')
for entries in [16,256,700,1024,2000,4000,4096,10000]:
 p=corpus/f'entries-{entries}';p.mkdir()
 for i in range(entries):
  name=f'Pad{i:05}.ts';name=name.ljust(128,'x') if entries in [700,1024,2000] else name
  (p/name).write_text('export type Pad = string;\n')
 (p/'Host.vue').write_text('<script setup lang="ts">'+''.join(f'import type {{P{i}}} from "./types{i}.ts";\n' for i in range(8))+'type Props='+' & '.join(f'P{i}' for i in range(8))+';const p=defineProps<Props>();</script><template><div>{{p.p0}} {{directoryProbeMissing}}</div></template>\n')
 (p/'Peer.vue').write_text('<template><div/></template>')
 for i in range(8):(p/f'types{i}.ts').write_text(f'export interface P{i} {{ p{i}: string }}\n')
identity['directoryMetadata']=[{'paddingEntries':n,'entryCount':len(list((corpus/f'entries-{n}').iterdir())),'stSize':(corpus/f'entries-{n}').stat().st_size,'stBlocks':(corpus/f'entries-{n}').stat().st_blocks,'filesystem':subprocess.check_output(['stat','-f','-c','%T:%S',str(corpus/f'entries-{n}')],text=True).strip(),'paddingFilenameBytes':128 if n in [700,1024,2000] else 11} for n in [16,256,700,1024,2000,4000,4096,10000]];save()
for count in [1000,10000]:
 p=corpus/f'lint-{count}';p.mkdir()
 for i in range(count):
  marker='{{ directoryProbeMissing }}' if i in [0,count-1] else ''
  (p/f'Component{i:05}.vue').write_text('<script setup lang="ts">type Props={message:string;count:number};const p=defineProps<Props>();</script><template><div>{{p.message}}'+marker+'</div></template>\n')
manifest=[{'path':str(p.relative_to(corpus)),'bytes':p.stat().st_size,'sha256':hashlib.sha256(p.read_bytes()).hexdigest()} for p in sorted(corpus.rglob('*')) if p.is_file()];(root/'input-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n');identity['inputManifestSha256']=hashlib.sha256((root/'input-manifest.json').read_bytes()).hexdigest();save()
for sha in [base,head]:subprocess.run(['git','fetch','--no-tags','origin',sha],check=True)
env=dict(os.environ,SOURCE_DATE_EPOCH=subprocess.check_output(['git','show','-s','--format=%ct',base],text=True).strip(),DIRECTORY_CORPUS_ROOT=str(corpus),RUST_MIN_STACK='16777216',RAYON_NUM_THREADS='1',GOMAXPROCS='1',NO_COLOR='1',VIZE_RELEASE_VERSION='0.474.0-dev')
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
 for command,package,target in [('test','vize_atelier_sfc','vize_atelier_sfc'),('build','vize','vize')]:
  args=['cargo',command,'--locked','--release','--target','x86_64-unknown-linux-gnu','-p',package,'--message-format=json']+(['--lib','--no-run'] if command=='test' else [])
  if command=='build':
   floor=subprocess.check_output(['node','tools/support/github/glibc-floor.ts','target','x86_64-unknown-linux-gnu'],cwd=checkout,text=True).strip()
   args=['cargo','zigbuild','--locked','--release','-p',package,'--target',floor,'--message-format=json']
  identity.setdefault('buildCommands',[]).append({'side':label,'kind':command,'argv':args,'cwd':str(checkout),'VIZE_RELEASE_VERSION':'0.474.0-dev'});save()
  log=root/f'{label}-{command}-build.jsonl'
  with log.open('wb') as f:subprocess.run(args,cwd=checkout,env=build_env,stdout=f,check=True)
  records=[json.loads(line) for line in log.read_text().splitlines() if line.startswith('{')];artifacts=[a for a in records if a.get('reason')=='compiler-artifact' and a.get('executable') and a['target']['name']==target];assert len(artifacts)==1
  if command=='build':
   floor_proof=subprocess.check_output(['node','tools/ci/commands/github/verify-glibc-symbols.ts',artifacts[0]['executable']],cwd=checkout,text=True)
   identity.setdefault('glibcFloorProofs',[]).append({'side':label,'stdout':floor_proof});save()
  a=artifacts[0];assert 'profiling' not in a['features'] and 'micro-profiling' not in a['features'];binary=root/f'{label}-{target}';shutil.copy2(a['executable'],binary);images[(label,command)]=binary;identity['images'].append({'side':label,'source':sha,'kind':command,'sha256':hashlib.sha256(binary.read_bytes()).hexdigest(),'cargoArtifact':a,'separateTargetDirectory':build_env['CARGO_TARGET_DIR'],'sourceOriginalSha256':hashlib.sha256(original).hexdigest(),'harnessAppendOnly':True});save()
 (root/f'{label}-directory-index.rs').write_bytes((checkout/'crates/vize_atelier_sfc/src/script/context/source_snapshot/directory_index.rs').read_bytes())
for side in ['base','head']:
 with (root/(side+'-context-tests.stdout')).open('wb') as out,(root/(side+'-context-tests.stderr')).open('wb') as err:subprocess.run([str(images[(side,'test')]),'script::context','--test-threads=1'],cwd=corpus,env=env,stdout=out,stderr=err,check=True)
goldens={};all_rows=[]
for pair in range(3):
 for label in (['base','head'] if pair%2==0 else ['head','base']):
  binary=images[(label,'test')];assert hashlib.sha256(binary.read_bytes()).hexdigest()==next(x['sha256'] for x in identity['images'] if x['side']==label and x['kind']=='test')
  out=root/f'functions-{pair}-{label}.stdout';err=out.with_suffix('.stderr')
  with out.open('wb') as o,err.open('wb') as e:subprocess.run(['taskset','-c','0',str(binary),'directory_benchmark::measure_actual_directory_work','--ignored','--nocapture','--test-threads=1'],stdout=o,stderr=e,env=env,check=True)
  rows=[json.loads(line.split('DIRPAIR ',1)[1]) for line in out.read_text().splitlines() if 'DIRPAIR ' in line];assert len(rows)==833
  for row in rows:
   if row['kind']=='sample':assert row['correct']==row['iterations']*(row.get('probes',1));all_rows.append({'pair':pair,'side':label,**row})
   if row['kind']=='oracle':
    key=(row['entries'],row['case']);packet=json.dumps(row,sort_keys=True);assert key not in goldens or goldens[key]==packet;goldens[key]=packet
  (root/f'functions-{pair}-{label}.json').write_text(json.dumps(rows,indent=2)+'\n')
(root/'function-samples.json').write_text(json.dumps(all_rows,indent=2)+'\n')
cli=[];packets={}
for case,count,pattern in [('single-large-directory',10000,'Component00001.vue'),('flat-1000',1000,'*.vue'),('flat-10000',10000,'*.vue')]:
 for trial in range(22):
  warm=trial<2
  for label in (['base','head'] if trial%2==0 else ['head','base']):
   binary=images[(label,'build')];assert hashlib.sha256(binary.read_bytes()).hexdigest()==next(x['sha256'] for x in identity['images'] if x['side']==label and x['kind']=='build')
   d,out,err=observed(f'lint-{case}-{trial}-{label}',[str(binary),'lint','--no-config','--format','json',str(corpus/f'lint-{count}'/pattern)]);assert d['exitCode']==0
   if pattern=='*.vue':
    packet=json.loads(out);assert len(packet)==count and len({r['file'] for r in packet})==count
    assert sum(r['errorCount'] for r in packet)==0 and sum(r['warningCount'] for r in packet)==count*3+2
    undefined=[(r,m) for r in packet for m in r['messages'] if m['ruleId']=='vue/no-undefined-refs']
    assert len(undefined)==2 and {pathlib.Path(r['file']).name for r,m in undefined}=={'Component00000.vue',f'Component{count-1:05}.vue'}
    assert all(m['severity']==1 and 'directoryProbeMissing' in m['message'] for r,m in undefined)
   else:
    packet=json.loads(out);assert len(packet)==1 and packet[0]['file']==str(corpus/f'lint-{count}'/pattern)
    assert packet[0]['errorCount']==0 and packet[0]['warningCount']==3
    assert sorted(m['ruleId'] for m in packet[0]['messages'])==['script/define-props-destructuring','vue/mustache-interpolation-spacing','vue/mustache-interpolation-spacing']
   body=out+b'\nSTDERR\n'+err;assert case not in packets or packets[case]==body;packets[case]=body
   cli.append({'side':label,'case':case,'directoryEntries':count,'matchedFiles':count if pattern=='*.vue' else 1,'trial':trial,'warmup':warm,'observation':d,'stdoutSha256':hashlib.sha256(out).hexdigest(),'stderrSha256':hashlib.sha256(err).hexdigest()})
# The sparse controls above remain intact. These normal CLI cases exercise
# the same imported type world as the function cohorts, including both sides
# of the index entry cap. Preserve every diagnostic byte on both revisions.
for count in [16,256,700,1024,2000,4000,4096,10000]:
 case=f'eight-type-imports-{count}'
 for trial in range(22):
  for label in (['base','head'] if trial%2==0 else ['head','base']):
   binary=images[(label,'build')];assert hashlib.sha256(binary.read_bytes()).hexdigest()==next(x['sha256'] for x in identity['images'] if x['side']==label and x['kind']=='build')
   d,out,err=observed(f'lint-{case}-{trial}-{label}',[str(binary),'lint','--no-config','--format','json',str(corpus/f'entries-{count}'/'Host.vue')]);assert d['exitCode']==0
   packet=json.loads(out);assert len(packet)==1 and packet[0]['file']==str(corpus/f'entries-{count}'/'Host.vue') and packet[0]['errorCount']==0
   undefined=[m for m in packet[0]['messages'] if m['ruleId']=='vue/no-undefined-refs'];assert len(undefined)==1 and undefined[0]['severity']==1 and 'directoryProbeMissing' in undefined[0]['message']
   body=out+b'\nSTDERR\n'+err;assert case not in packets or packets[case]==body;packets[case]=body
   cli.append({'side':label,'case':case,'directoryEntries':count+10,'matchedFiles':1,'trial':trial,'warmup':trial<2,'observation':d,'stdoutSha256':hashlib.sha256(out).hexdigest(),'stderrSha256':hashlib.sha256(err).hexdigest()})
# Normal shipping CLI source builds: preserve the entire emitted JavaScript.
# All original function/lint observations stay intact; validation is untimed.
import re
build_samples=[];build_packets={};output=root/'compiled-output'
for count in [16,256,700,1024,2000,4000,4096,10000]:
 case=f'eight-type-imports-build-{count}'
 for trial in range(22):
  for label in (['base','head'] if trial%2==0 else ['head','base']):
   binary=images[(label,'build')];assert hashlib.sha256(binary.read_bytes()).hexdigest()==next(x['sha256'] for x in identity['images'] if x['side']==label and x['kind']=='build')
   if output.exists():shutil.rmtree(output)
   prefix=f'build-{case}-{trial}-{label}'
   d,out,err=observed(prefix,[str(binary),'build','--no-config','--threads','1','--output',str(output),str(corpus/f'entries-{count}'/'Host.vue')]);assert d['exitCode']==0
   assert sorted(p.name for p in output.iterdir())==['Host.js']
   code=(output/'Host.js').read_bytes();assert len(code)>100
   assert all(re.search(rb'\b'+f'p{i}'.encode()+rb'\b',code) for i in range(8))
   (root/(prefix+'-output.js')).write_bytes(code)
   clean=re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]','',err.decode())
   clean,matches=re.subn(r'(?m)(^✓ 1 file compiled in )\d+\.\d{4}s$',r'\1<elapsed>s',clean);assert matches==1,clean
   packet={'codeSha256':hashlib.sha256(code).hexdigest(),'codeBytes':len(code),'stdout':out.decode(),'stderrExceptElapsedSummary':clean}
   assert case not in build_packets or build_packets[case]==packet;build_packets[case]=packet
   build_samples.append({'case':case,'directoryEntries':count+10,'side':label,'trial':trial,'warmup':trial<2,'observation':d,'stdoutSha256':hashlib.sha256(out).hexdigest(),'stderrSha256':hashlib.sha256(err).hexdigest(),'packet':packet})
(root/'build-samples.json').write_text(json.dumps(build_samples,indent=2)+'\n');identity['buildNormalSamples']=sum(not r['warmup'] for r in build_samples);identity['buildWarmupSamples']=sum(r['warmup'] for r in build_samples);identity['completeBuildPacketCases']=len(build_packets);save()

# Save every completed product before testing the independent startup observer.
(root/'cli-samples.json').write_text(json.dumps(cli,indent=2)+'\n');identity['cliSamples']=len(cli);identity['warmupCliSamples']=sum(x['warmup'] for x in cli);save()
startup_images={}
for side in ['base','head']:
 directory=root/('startup-'+side);directory.mkdir()
 alias=directory/'vize';alias.symlink_to(images[(side,'build')]);startup_images[side]=alias
identity['startupBinaryAliases']={side:str(path)for side,path in startup_images.items()};save()
startup=[];startup_packets={}
for flag in ['--version','--help']:
 for trial in range(22):
  for label in (['base','head'] if trial%2==0 else ['head','base']):
   binary=startup_images[label]
   assert hashlib.sha256(binary.read_bytes()).hexdigest()==next(x['sha256']for x in identity['images']if x['side']==label and x['kind']=='build')
   prefix=f'startup-{flag.removeprefix("--")}-{trial}-{label}'
   d,out,err=observed(prefix,[str(binary),flag]);assert d['exitCode']==0 and out
   packet=(out,err);assert flag not in startup_packets or startup_packets[flag]==packet;startup_packets[flag]=packet
   startup.append({'side':label,'flag':flag,'trial':trial,'warmup':trial<2,'observation':d,'stdoutSha256':hashlib.sha256(out).hexdigest(),'stderrSha256':hashlib.sha256(err).hexdigest()})
(root/'startup-samples.json').write_text(json.dumps(startup,indent=2)+'\n');identity['startupNormalSamples']=sum(not r['warmup'] for r in startup);identity['startupWarmupSamples']=sum(r['warmup'] for r in startup);save()

(root/'function-samples.json').write_text(json.dumps(all_rows,indent=2)+'\n');(root/'cli-samples.json').write_text(json.dumps(cli,indent=2)+'\n');identity['complete']=True;identity['functionSamples']=len(all_rows);identity['worldOracleCohorts']=len(goldens);identity['cliSamples']=len(cli);identity['warmupCliSamples']=sum(x['warmup'] for x in cli);save();print(json.dumps({'root':str(root),'functionSamples':len(all_rows),'worldOracles':len(goldens),'cliSamples':len(cli),'allPacketsIdentical':True}))
