import hashlib,json,os,shutil,statistics,subprocess,sys,time
from pathlib import Path
base,head=map(lambda x:Path(x).resolve(),sys.argv[1:3])
out=Path(sys.argv[3]).resolve();out.mkdir(parents=True,exist_ok=False)
root=out/'working';raw=[];manifest=[]
config=json.dumps({'linter':{'preset':'incremental','rules':{'vue/no-boolean-attr-value':'warn'}}},sort_keys=True)+'\n'
env={**os.environ,'RAYON_NUM_THREADS':'1','NO_COLOR':'1'}
for label,exe in [('base',base),('head',head)]:
 version=subprocess.run([str(exe),'--version'],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120)
 assert version.returncode==0
 (out/f'{label}-binary.json').write_text(json.dumps({'path':str(exe),'sha256':hashlib.sha256(exe.read_bytes()).hexdigest(),'bytes':exe.stat().st_size,'version':version.stdout.decode()},indent=2)+'\n')
def source_pair(edits):
    attrs='disabled' if edits==0 else 'disabled="disabled" checked="checked"' if edits==2 else 'disabled="disabled"'
    fixed_attrs='disabled checked' if edits==2 else 'disabled'
    rows=1 if edits<=2 else edits
    source='<template>\n'+''.join(f'  <input {attrs} />\n' for _ in range(rows))+'</template>\n'
    fixed='<template>\n'+''.join(f'  <input {fixed_attrs} />\n' for _ in range(rows))+'</template>\n'
    return source,fixed
for edits in [0,1,2,16,128,'mixed']:
    counts=[edits]*512 if edits!='mixed' else [0]*128+[1]*192+[2]*128+[16]*48+[128]*16
    state=0x6876
    if edits=='mixed':
        for i in range(len(counts)-1,0,-1):
            state=(state*6364136223846793005+1)&((1<<64)-1)
            j=state%(i+1);counts[i],counts[j]=counts[j],counts[i]
    corpus=out/f'input-{edits}';corpus.mkdir()
    (corpus/'vize.config.json').write_text(config)
    expected={}
    sources={}
    for index,count in enumerate(counts):
        source,fixed=source_pair(count)
        name=f'Fixture{index:04}.vue'
        (corpus/name).write_text(source)
        expected[name]=fixed.encode()
        sources[name]=source.encode()
    def fingerprint(files):
        digest=hashlib.sha256()
        for name,body in sorted(files.items()):
            digest.update(name.encode()+b'\0'+body+b'\0')
        return digest.hexdigest()
    manifest.append({'scenario':edits,'files':512,'fileOrder':counts,'shuffleSeed':'0x6876' if edits=='mixed' else None,'sourceSha256':fingerprint(sources),'fixedSha256':fingerprint(expected),'sourceBytes':sum(map(len,sources.values())),'fixedBytes':sum(map(len,expected.values())),'configuration':json.loads(config)})
    def run(exe,phase,pair):
        if root.exists():shutil.rmtree(root)
        shutil.copytree(corpus,root)
        command=[str(exe),'lint','.','--config','vize.config.json','--fix','--format','plain','--quiet']
        started=time.perf_counter_ns()
        completed=subprocess.run(command,cwd=root,env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120)
        elapsed=time.perf_counter_ns()-started
        prefix=f'{edits}-pair-{pair:02}-{phase}'
        (out/f'{prefix}.stdout').write_bytes(completed.stdout)
        (out/f'{prefix}.stderr').write_bytes(completed.stderr)
        assert completed.returncode==0, (command,completed.returncode,completed.stdout,completed.stderr)
        actual=sorted(root.glob('*.vue'))
        assert len(actual)==512
        for file in actual:assert file.read_bytes()==expected[file.name], (file,file.read_bytes(),expected[file.name])
        return {'scenario':edits,'pair':pair,'phase':phase,'elapsedNs':elapsed,'stdoutSha256':hashlib.sha256(completed.stdout).hexdigest(),'stderrSha256':hashlib.sha256(completed.stderr).hexdigest(),'exitCode':completed.returncode}
    for phase,exe in [('warm-base',base),('warm-head',head)]:run(exe,phase,99)
    for pair in range(15):
        order=[('base',base),('head',head)] if pair%2==0 else [('head',head),('base',base)]
        order.extend([('control-a',base),('control-b',base)])
        observations=[run(exe,phase,pair) for phase,exe in order]
        assert len({(r['stdoutSha256'],r['stderrSha256']) for r in observations})==1, observations
        raw.extend(observations)
        (out/'raw.json').write_text(json.dumps(raw,indent=2)+'\n')
    selected=[r for r in raw if r['scenario']==edits]
    pairs=[]
    for pair in range(15):
        values={r['phase']:r['elapsedNs'] for r in selected if r['pair']==pair}
        pairs.append({'pair':pair,**values,'headOverBase':values['head']/values['base'],'controlOverControl':values['control-b']/values['control-a']})
    result={'scenario':edits,'files':512,'baseMedianMs':statistics.median(p['base'] for p in pairs)/1e6,'headMedianMs':statistics.median(p['head'] for p in pairs)/1e6,'medianRatio':statistics.median(p['headOverBase'] for p in pairs),'controlMedianRatio':statistics.median(p['controlOverControl'] for p in pairs),'pairs':pairs}
    (out/f'summary-{edits}.json').write_text(json.dumps(result,indent=2)+'\n')
    print(json.dumps({k:v for k,v in result.items() if k!='pairs'}),flush=True)
(out/'corpus.json').write_text(json.dumps(manifest,indent=2)+'\n')
shutil.rmtree(root)
