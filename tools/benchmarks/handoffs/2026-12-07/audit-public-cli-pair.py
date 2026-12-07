import collections,hashlib,json,statistics,sys,zipfile
from pathlib import Path
archive=Path(sys.argv[1]);sha=lambda b:hashlib.sha256(b).hexdigest()
with zipfile.ZipFile(archive) as z:
 identity=json.loads(z.read('identity.json'));assert identity['schema']=='vize.publicDirectoryCliPair.v1' and identity['complete']
 assert identity['versions']=={'base':'0.855.0','head':'0.856.0'} and identity['normalSamples']==480 and identity['warmupSamples']==48
 assert sha(z.read('public-directory-pair.py'))==identity['harnessSha256'] and sha(z.read('command-rusage.c'))==identity['observerSourceSha256']
 assert sha(z.read('input-manifest.json'))==identity['inputManifestSha256'];manifest=json.loads(z.read('input-manifest.json'));assert len(manifest)==16418 and len({r['path'] for r in manifest})==len(manifest)
 assert len(identity['images'])==2 and len({r['binarySha256'] for r in identity['images']})==2
 for image in identity['images']:
  assert image['version']==identity['versions'][image['side']] and image['release']['publishedAt'] and image['release']['tag']=='v'+image['version']
  assert image['asset']['name']=='vize-x86_64-unknown-linux-gnu.tar.gz' and image['asset']['digest'].startswith('sha256:')
 for row in identity['directoryMetadata']:
  assert row['entries']==row['paddingEntries']+10
  names=[r['path'].split('/')[-1] for r in manifest if r['path'].startswith(f"entries-{row['paddingEntries']}/Pad")]
  assert len(names)==row['paddingEntries'] and all(len(n.encode())==(128 if row['paddingEntries']==2000 else 11) for n in names)
 controls={kind:json.loads(z.read('control-'+kind+'.json')) for kind in ['cpu','sleep','memory']};assert all(r['exitCode']==0 and r['signal']==0 for r in controls.values())
 assert controls['cpu']['userCpuUs']+controls['cpu']['systemCpuUs']>=18000 and controls['sleep']['wallNs']>=18000000 and controls['sleep']['userCpuUs']+controls['sleep']['systemCpuUs']<7000 and controls['memory']['maxRssKiB']>=7000
 rows=json.loads(z.read('samples.json'));assert len(rows)==528 and sum(not r['warmup'] for r in rows)==480
 packets={};keys=set()
 for row in rows:
  key=(row['case'],row['side'],row['trial']);assert key not in keys;keys.add(key);assert row['warmup']==(row['trial']<2) and 0<=row['trial']<22
  label=f"run-{row['case']}-{row['trial']}-{row['side']}";observation=json.loads(z.read(label+'.json'));assert observation==row['observation'] and observation['exitCode']==0 and observation['signal']==0
  assert observation['userCpuUs']+observation['systemCpuUs']>0 and observation['wallNs']>0 and observation['maxRssKiB']>0
  out,err=z.read(label+'.stdout'),z.read(label+'.stderr');assert sha(out)==row['stdoutSha256'] and sha(err)==row['stderrSha256']
  case,=[c for c in identity['cases'] if c['id']==row['case']];assert row['operation']==case['operation']
  argv=json.loads(z.read(label+'.command.json'));assert argv['affinity']=='0' and argv['RAYON_NUM_THREADS']=='1' and argv['GOMAXPROCS']=='1'
  path=argv['argv'][-1];assert path.endswith(f"/entries-{case['paddingEntries']}/{case['filename']}")
  if case['operation']=='lint':
   file,=json.loads(out);assert file['file']==path and file['errorCount']==0 and file['warningCount']==sum(m['severity']==1 for m in file['messages'])
   planted=[m for m in file['messages'] if m['ruleId']=='vue/no-undefined-refs' and 'publicDirectoryMissing' in m['message']];assert len(planted)==1 and planted[0]['severity']==1
   assert argv['argv'][1:]==['lint','--no-config','--format','json',path]
   packet={'operation':'lint','stdout':out.decode(),'stderr':err.decode()}
  else:
   assert case['operation']=='build'
   import re
   code=z.read(label+'-output.js');assert len(code)>100 and b'publicDirectoryMissing' in code
   assert all(re.search(rb'\b'+f'p{i}'.encode()+rb'\b',code) for i in range(8)) if case['filename']=='Host.vue' else b'message' in code
   clean=re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]','',err.decode());clean,count=re.subn(r'(?m)(^✓ 1 file compiled in )\d+\.\d{4}s$',r'\1<elapsed>s',clean);assert count==1
   destination=str(Path(argv['cwd']).parent/'compiled-output');assert argv['argv'][1:]==['build','--no-config','--threads','1','--output',destination,path]
   packet={'operation':'build','codeSha256':sha(code),'codeBytes':len(code),'outputFile':Path(path).with_suffix('.js').name,'stdout':out.decode(),'stderrExceptElapsedSummary':clean}
  assert packet==row['packet'];assert row['case'] not in packets or packets[row['case']]==packet;packets[row['case']]=packet
 assert len(packets)==12
 pairs=[];summary=[]
 for case in identity['cases']:
  label=case['id'];absolute={};ratios=collections.defaultdict(list)
  for trial in range(2,22):
   values={}
   for side in ['base','head']:
    row,=[r for r in rows if (r['case'],r['side'],r['trial'])==(label,side,trial)];o=row['observation'];values[side]={'cpuUs':o['userCpuUs']+o['systemCpuUs'],'wallNs':o['wallNs'],'maxRssKiB':o['maxRssKiB']}
   r={k:values['head'][k]/values['base'][k] for k in values['base']}
   for metric,value in r.items():ratios[metric].append(value)
   pairs.append({'case':label,'trial':trial,**values,'ratios':r})
  for side in ['base','head']:
   observations=[r['observation'] for r in rows if r['case']==label and r['side']==side and not r['warmup']];assert len(observations)==20
   absolute[side]={'cpuUs':statistics.median(r['userCpuUs']+r['systemCpuUs'] for r in observations),'wallNs':statistics.median(r['wallNs'] for r in observations),'maxRssKiB':statistics.median(r['maxRssKiB'] for r in observations)}
  summary.append({**case,**absolute,'medianPairedRatios':{k:statistics.median(v) for k,v in ratios.items()},'allNormalRatios':dict(ratios)})
 result={'schema':'vize.publicDirectoryCliPairAudit.v1','driver':identity['driver'],'replica':identity['replica'],'versions':identity['versions'],'images':identity['images'],'inputManifestSha256':identity['inputManifestSha256'],'harnessSha256':identity['harnessSha256'],'observerSourceSha256':identity['observerSourceSha256'],'normalSamples':480,'warmupSamples':48,'identicalCompletePacketCases':len(packets),'pairs':pairs,'summary':summary,'buildOutputContract':'Complete emitted JS bytes and stdout match. Raw stderr is retained; only ANSI color and the exact elapsed success-summary scalar are normalized for build diagnostic parity. Lint stdout/stderr matches byte for byte.','scope':'Twenty alternating normal pairs per cohort after two warmup pairs. Fresh published standalone Rust build/lint processes on a warm filesystem. CPU wait4 user+system; wall and child peak RSS retained. Job summaries are separate, not confidence intervals or whole-LSP/typechecker results.'}
output=archive.with_name(archive.stem+'-independent-audit.json');output.write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({k:result[k] for k in ['replica','normalSamples','warmupSamples','summary']}))
