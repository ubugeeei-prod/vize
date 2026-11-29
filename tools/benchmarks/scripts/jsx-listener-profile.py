import hashlib, json, os, pathlib, statistics, subprocess, time

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root / 'listener-measurements'
out.mkdir()
observer = root / 'tools/benchmarks/scripts/jsx-listener-profile.rs'
receipt = {'observerSha256': hashlib.sha256(observer.read_bytes()).hexdigest(), 'workflowSha': os.environ['GITHUB_SHA'], 'roles': {}, 'pairs': []}
receipt['rustc'] = subprocess.check_output(['rustc','-Vv'],text=True)
for role in ['base','head']:
    source = root / role
    (source/'crates/vize_atelier_jsx/tests/listener_profile.rs').write_bytes(observer.read_bytes())
    revision = subprocess.check_output(['git','rev-parse','HEAD'],cwd=source,text=True).strip()
    assert subprocess.check_output(['git','diff','--name-only'],cwd=source,text=True)==''
    env = dict(os.environ, CARGO_TARGET_DIR=os.environ['RUNNER_TEMP']+'/jsx-listener-'+role)
    argv = ['cargo','test','--locked','--profile','ci-opt','-p','vize_atelier_jsx','--test','listener_profile','--no-run','--message-format=json-render-diagnostics']
    build = subprocess.run(argv,cwd=source,env=env,capture_output=True,text=True,timeout=1800)
    (out/(role+'-build.stdout.jsonl')).write_text(build.stdout)
    (out/(role+'-build.stderr.txt')).write_text(build.stderr)
    assert build.returncode==0,build.stderr[-5000:]
    artifacts = [json.loads(line) for line in build.stdout.splitlines()]
    built = [row for row in artifacts if row.get('reason')=='compiler-artifact' and row.get('target',{}).get('name')=='listener_profile' and row.get('executable')]
    assert len(built)==1
    binary = pathlib.Path(built[0]['executable'])
    receipt['roles'][role] = {'revision':revision,'binary':str(binary),'sha256':hashlib.sha256(binary.read_bytes()).hexdigest(),'argv':argv,'features':built[0]['features'],'profile':built[0]['profile']}
    assert not built[0]['profile']['debug_assertions']
    assert 'profiling' not in built[0]['features']
for pair in range(5):
    for role in (['base','head'] if pair%2==0 else ['head','base']):
        path = out/f'{role}-{pair}.json'
        env = dict(os.environ,VIZE_LISTENER_PROFILE=str(path))
        start = time.monotonic_ns()
        run = subprocess.run([receipt['roles'][role]['binary'],'--exact','capture_listener_profile','--nocapture'],cwd=root/role,env=env,capture_output=True,text=True,timeout=180)
        receipt['pairs'].append({'pair':pair,'role':role,'elapsedNs':time.monotonic_ns()-start,'status':run.returncode})
        (out/f'{role}-{pair}.stdout.txt').write_text(run.stdout)
        (out/f'{role}-{pair}.stderr.txt').write_text(run.stderr)
        assert run.returncode==0,run.stderr
rows=[]
for index in range(36):
    base=[json.loads((out/f'base-{pair}.json').read_text())[index] for pair in range(5)]
    head=[json.loads((out/f'head-{pair}.json').read_text())[index] for pair in range(5)]
    for a,b in zip(base,head):
        assert (a['source'],a['mode'],a['iterations'])==(b['source'],b['mode'],b['iterations'])
        if a['callbacks'] or a['mode'] in ['vdom','vapor-ssr']: assert a['output']==b['output']
    a=[statistics.median(row['samplesNs'])/row['iterations'] for row in base]
    b=[statistics.median(row['samplesNs'])/row['iterations'] for row in head]
    rows.append({'count':base[0]['count'],'kind':base[0]['kind'],'callbacks':base[0]['callbacks'],'mode':base[0]['mode'],'baseMedianNs':statistics.median(a),'headMedianNs':statistics.median(b),'pairedRatio':statistics.median([y/x for x,y in zip(a,b)]),'baseProcessMediansNs':a,'headProcessMediansNs':b,'baseOutputBytes':len(base[0]['output'].encode()),'headOutputBytes':len(head[0]['output'].encode())})
(out/'receipt.json').write_text(json.dumps(receipt,indent=2)+'\n')
(out/'summary.json').write_text(json.dumps(rows,indent=2)+'\n')
print(json.dumps(rows,indent=2))
