"""Published standalone CLI processes; never mix these with source/function timings."""
import hashlib,io,json,os,pathlib,re,shutil,statistics,subprocess,tarfile,time,urllib.request
root=(pathlib.Path(os.environ['RUNNER_TEMP'])/'public-directory-pair').resolve();root.mkdir()
driver=pathlib.Path(os.environ['VIZE_CI_FILES']);sha=lambda b:hashlib.sha256(b).hexdigest()
calibrate=os.environ.get('PUBLIC_CALIBRATE_ONLY')=='true'
versions={'base':'0.855.0'} if calibrate else {'base':'0.855.0','head':'0.856.0'}
identity={'schema':'vize.publicDirectoryCliPair.v1','driver':os.environ['GITHUB_SHA'],'replica':os.environ['DIRECTORY_REPLICA'],'versions':versions,'complete':False,'scope':'Actual published GNU x64 standalone Rust lint/build processes on a warm filesystem, CPU0, Rayon1. Not whole-LSP, typechecker or mapper throughput. All normal observations retained, independent jobs not pooled.','images':[],'facts':{k:subprocess.check_output(v,text=True).strip() for k,v in {'kernel':['uname','-a'],'libc':['getconf','GNU_LIBC_VERSION'],'cpu':['lscpu','--json'],'cc':['cc','--version'],'pageBytes':['getconf','PAGESIZE']}.items()}}
identity['harnessSha256']=sha(pathlib.Path(__file__).read_bytes());(root/'public-directory-pair.py').write_bytes(pathlib.Path(__file__).read_bytes())
def save():(root/'identity.json').write_text(json.dumps(identity,indent=2)+'\n')
def get(url,api=False):
 headers={'User-Agent':'vize-public-cli-pair'}
 if api:headers['Authorization']='Bearer '+os.environ['GH_TOKEN']
 for attempt in range(4):
  try:
   with urllib.request.urlopen(urllib.request.Request(url,headers=headers),timeout=60) as r:return r.read()
  except Exception:
   if attempt==3:raise
   time.sleep(2)
images={};save()
for side,version in versions.items():
 release=json.loads(get('https://api.github.com/repos/ubugeeei-prod/vize/releases/tags/v'+version,True));assert not release['draft'] and release['published_at']
 assets=[];page=1
 while True:
  batch=json.loads(get(f"https://api.github.com/repos/ubugeeei-prod/vize/releases/{release['id']}/assets?per_page=100&page={page}",True));assets.extend(batch)
  if len(batch)<100:break
  page+=1
 asset,=[a for a in assets if a['name']=='vize-x86_64-unknown-linux-gnu.tar.gz'];assert asset['state']=='uploaded' and asset['size']>0
 body=get(asset['browser_download_url']+'?vize_cli_pair='+str(time.time_ns()));assert 'sha256:'+sha(body)==asset['digest'] and len(body)==asset['size']
 with tarfile.open(fileobj=io.BytesIO(body),mode='r:gz') as archive:
  candidates=[m for m in archive.getmembers() if m.isfile() and pathlib.PurePosixPath(m.name).name=='vize'];member,=candidates
  assert not pathlib.PurePosixPath(member.name).is_absolute() and '..' not in pathlib.PurePosixPath(member.name).parts
  binary=archive.extractfile(member).read();assert binary.startswith(b'\x7fELF')
 image=root/(side+'-vize');image.write_bytes(binary);image.chmod(0o755);images[side]=image
 version_result=subprocess.run([str(image),'--version'],capture_output=True,text=True,check=True);assert re.search(r'(?<![0-9.])v?'+re.escape(version)+r'(?![0-9.])',version_result.stdout)
 identity['images'].append({'side':side,'version':version,'binarySha256':sha(binary),'versionStdout':version_result.stdout,'release':{'id':release['id'],'tag':release['tag_name'],'publishedAt':release['published_at'],'url':release['html_url']},'asset':{k:asset[k] for k in ['id','name','size','digest','browser_download_url']}});save()
assert len(identity['images'])==1 if calibrate else identity['images'][0]['binarySha256']!=identity['images'][1]['binarySha256']
corpus=root/'corpus';corpus.mkdir();cases=[]
for entries in [16,256,2000,4096,10000]:
 folder=corpus/f'entries-{entries}';folder.mkdir()
 for i in range(entries):
  name=f'Pad{i:05}.ts';name=name.ljust(128,'x') if entries==2000 else name
  (folder/name).write_text('export type Pad = string;\n')
 for i in range(8):(folder/f'types{i}.ts').write_text(f'export interface P{i} {{ p{i}: string }}\n')
 prefix='\n'.join(f"import type {{P{i}}} from './types{i}';" for i in range(8));props=' & '.join(f'P{i}' for i in range(8))
 (folder/'Host.vue').write_text(f'<script setup lang="ts">\n{prefix}\ntype Props={props};const p=defineProps<Props>();\n</script><template><div>{{{{p.p0}}}}{{{{publicDirectoryMissing}}}}</div></template>\n')
 (folder/'Inline.vue').write_text('<script setup lang="ts">type Props={message:string};const p=defineProps<Props>();</script><template><div>{{p.message}}{{publicDirectoryMissing}}</div></template>\n')
 cases.append({'id':f'eight-imports-{entries}','paddingEntries':entries,'filename':'Host.vue'})
cases.append({'id':'inline-10000','paddingEntries':10000,'filename':'Inline.vue'})
cases=[{**case,'id':operation+'-'+case['id'],'operation':operation} for operation in ['lint','build'] for case in cases]
manifest=[{'path':str(p.relative_to(corpus)),'bytes':p.stat().st_size,'sha256':sha(p.read_bytes())} for p in sorted(corpus.rglob('*')) if p.is_file()];(root/'input-manifest.json').write_text(json.dumps(manifest,indent=2)+'\n');identity['inputManifestSha256']=sha((root/'input-manifest.json').read_bytes());identity['cases']=cases;identity['directoryMetadata']=[{'paddingEntries':n,'entries':len(list((corpus/f'entries-{n}').iterdir())),'stSize':(corpus/f'entries-{n}').stat().st_size,'filesystem':subprocess.check_output(['stat','-f','-c','%T:%S',str(corpus/f'entries-{n}')],text=True).strip()} for n in [16,256,2000,4096,10000]];save()
observer=root/'command-rusage';source=(driver/'command-rusage.c').read_bytes();(root/'command-rusage.c').write_bytes(source);subprocess.run(['cc','-O2','-std=c11','-Wall','-Wextra','-Werror',str(driver/'command-rusage.c'),'-o',str(observer)],check=True);identity['observerSourceSha256']=sha(source);identity['observerImageSha256']=sha(observer.read_bytes());save()
env=dict(os.environ,RAYON_NUM_THREADS='1',GOMAXPROCS='1',NO_COLOR='1')
def observed(label,argv):
 paths=[root/(label+suffix) for suffix in ['.json','.stdout','.stderr']]
 (root/(label+'.command.json')).write_text(json.dumps({'argv':argv,'cwd':str(corpus),'affinity':'0','RAYON_NUM_THREADS':'1','GOMAXPROCS':'1'},indent=2)+'\n')
 r=subprocess.run(['taskset','-c','0',str(observer),*[str(p) for p in paths],'--',*argv],env=env,cwd=corpus,timeout=120)
 result=json.loads(paths[0].read_text());assert result['exitCode']==r.returncode and result['signal']==0
 return result,paths[1].read_bytes(),paths[2].read_bytes()
busy,_,_=observed('control-cpu',[str(observer),'--control-cpu']);blocked,_,_=observed('control-sleep',[str(observer),'--control-sleep']);memory,_,_=observed('control-memory',[str(observer),'--control-memory']);assert busy['userCpuUs']+busy['systemCpuUs']>=18000 and blocked['wallNs']>=18000000 and blocked['userCpuUs']+blocked['systemCpuUs']<7000 and memory['maxRssKiB']>=7000
output=root/'compiled-output'
def command(case,side):
 path=corpus/f"entries-{case['paddingEntries']}"/case['filename']
 if case['operation']=='build':
  if output.exists():shutil.rmtree(output)
  return [str(images[side]),'build','--no-config','--threads','1','--output',str(output),str(path)]
 return [str(images[side]),'lint','--no-config','--format','json',str(path)]
def packet(case,label,result,out,err):
 assert result['exitCode']==0
 path=corpus/f"entries-{case['paddingEntries']}"/case['filename']
 if case['operation']=='lint':
  file,=json.loads(out);assert file['file']==str(path) and file['errorCount']==0
  planted=[m for m in file['messages'] if m['ruleId']=='vue/no-undefined-refs' and 'publicDirectoryMissing' in m['message']];assert len(planted)==1 and planted[0]['severity']==1
  assert file['warningCount']==sum(m['severity']==1 for m in file['messages'])
  return {'operation':'lint','stdout':out.decode(),'stderr':err.decode()}
 name=path.with_suffix('.js').name;assert sorted(p.name for p in output.iterdir())==[name]
 code=(output/name).read_bytes();assert len(code)>100
 if case['filename']=='Host.vue':assert all(re.search(rb'\b'+f'p{i}'.encode()+rb'\b',code) for i in range(8)),code.decode()
 else:assert b'message' in code
 (root/(label+'-output.js')).write_bytes(code)
 clean=re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]','',err.decode())
 clean,count=re.subn(r'(?m)(^✓ 1 file compiled in )\d+\.\d{4}s$',r'\1<elapsed>s',clean);assert count==1,clean
 return {'operation':'build','codeSha256':sha(code),'codeBytes':len(code),'outputFile':name,'stdout':out.decode(),'stderrExceptElapsedSummary':clean}
if calibrate:
 identity['schema']='vize.publicDirectoryCliOracle.v1';identity['scope']='Published 0.854.0 input/diagnostic/compiled-prop calibration only; no performance comparison';identity['oracles']=[];save()
 for case in cases:
  label='oracle-'+case['id'];result,out,err=observed(label,command(case,'base'));product=packet(case,label,result,out,err)
  identity['oracles'].append({'case':case,'stdoutSha256':sha(out),'stderrSha256':sha(err),'packet':product});save()
 identity['complete']=True;save();print(json.dumps({'complete':True,'oracles':len(identity['oracles']),'scope':identity['scope']}));raise SystemExit(0)
rows=[];packets={}
for case in cases:
 for trial in range(22):
  warmup=trial<2
  order=['base','head'] if (trial+int(identity['replica']))%2==0 else ['head','base']
  for side in order:
   binary=images[side];assert sha(binary.read_bytes())==next(image['binarySha256'] for image in identity['images'] if image['side']==side)
   label=f"run-{case['id']}-{trial}-{side}";argv=command(case,side)
   result,out,err=observed(label,argv);product=packet(case,label,result,out,err)
   assert case['id'] not in packets or packets[case['id']]==product;packets[case['id']]=product
   rows.append({'case':case['id'],'operation':case['operation'],'side':side,'trial':trial,'warmup':warmup,'observation':result,'stdoutSha256':sha(out),'stderrSha256':sha(err),'packet':product})
(root/'samples.json').write_text(json.dumps(rows,indent=2)+'\n');identity['normalSamples']=sum(not r['warmup'] for r in rows);identity['warmupSamples']=sum(r['warmup'] for r in rows);identity['complete']=True;save();print(json.dumps({'complete':True,'normalSamples':identity['normalSamples'],'warmupSamples':identity['warmupSamples'],'identicalCompletePacketCases':len(packets)}))
