import hashlib, json, os, pathlib, statistics, subprocess, time
from jsx_listener_output import assert_listener_output

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root / 'babel-performance'
out.mkdir()
observer = root / os.environ.get('VIZE_SOURCE_OBSERVER','tools/benchmarks/scripts/jsx-babel-performance.rs')
capture_name = os.environ.get('VIZE_SOURCE_CAPTURE_NAME','capture_babel_performance')
profile_env = os.environ.get('VIZE_SOURCE_PROFILE_ENV','VIZE_BABEL_PROFILE')
filter_env = os.environ.get('VIZE_SOURCE_FILTER_ENV','VIZE_BABEL_FILTER')
receipt = {'captureName':capture_name,'profileEnvironmentKey':profile_env,'filterEnvironmentKey':filter_env,'changedCases':os.environ.get('VIZE_SOURCE_CHANGE_CASES','babel'),'driver': os.environ['GITHUB_SHA'], 'observerSha256': hashlib.sha256(observer.read_bytes()).hexdigest(), 'roles': {}, 'processes': []}
for key, argv in [('rustc', ['rustc', '-Vv']), ('cpu', ['lscpu']), ('glibc', ['ldd', '--version'])]:
    receipt[key] = subprocess.check_output(argv, text=True)
receipt['allocatorEnvironment'] = {key: os.environ.get(key) for key in ['GLIBC_TUNABLES', 'MALLOC_TRIM_THRESHOLD_', 'MALLOC_ARENA_MAX', 'MALLOC_MMAP_THRESHOLD_']}
for role in ['base', 'head']:
    source = root / role
    assert subprocess.check_output(['git', 'status', '--porcelain'], cwd=source, text=True) == ''
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=source, text=True).strip()
    (source / 'crates/vize_atelier_jsx/tests/babel_performance.rs').write_bytes(observer.read_bytes())
    argv = ['cargo', 'test', '--locked', '--profile', 'ci-opt', '-p', 'vize_atelier_jsx', '--test', 'babel_performance', '--no-run', '--message-format=json-render-diagnostics']
    run = subprocess.run(argv, cwd=source, env=dict(os.environ, CARGO_TARGET_DIR=os.environ['RUNNER_TEMP']+'/babel-perf-'+role), capture_output=True, text=True, timeout=1800)
    (out / (role+'-build.stdout.jsonl')).write_text(run.stdout)
    (out / (role+'-build.stderr.txt')).write_text(run.stderr)
    assert run.returncode == 0, run.stderr[-6000:]
    artifacts = [json.loads(line) for line in run.stdout.splitlines()]
    built = [a for a in artifacts if a.get('reason') == 'compiler-artifact' and a.get('target', {}).get('name') == 'babel_performance' and a.get('executable')]
    assert len(built) == 1
    a = built[0]
    assert not a['profile']['debug_assertions'] and 'profiling' not in a['features']
    binary = pathlib.Path(a['executable'])
    receipt['roles'][role] = {'revision':revision, 'argv':argv, 'binary':str(binary), 'sha256':hashlib.sha256(binary.read_bytes()).hexdigest(), 'bytes':binary.stat().st_size, 'profile':a['profile'], 'features':a['features']}

def run(role, pair, prefix, selector):
    packet = out / f'{prefix}-{role}-{pair}.json'
    memory = packet.with_suffix('.max-rss-kib.txt')
    env = dict(os.environ, **{profile_env:str(packet)})
    if selector is not None: env[filter_env] = selector
    else: env.pop(filter_env, None)
    argv = ['/usr/bin/time', '-f', '%M', '-o', str(memory), receipt['roles'][role]['binary'], '--exact', capture_name, '--nocapture']
    started = time.monotonic_ns()
    child = subprocess.run(argv, cwd=root/role, env=env, capture_output=True, text=True, timeout=180)
    receipt['processes'].append({'role':role, 'pair':pair, 'prefix':prefix, 'selector':selector, 'elapsedNs':time.monotonic_ns()-started, 'status':child.returncode, 'maxRssKiB':int(memory.read_text())})
    packet.with_suffix('.stderr.txt').write_text(child.stderr)
    assert child.returncode == 0, child.stderr
    return json.loads(packet.read_text())

def summarize(base, head):
    for a,b in zip(base,head):
        assert (a['source'],a['kind'],a['mode'],a['iterations']) == (b['source'],b['kind'],b['mode'],b['iterations'])
        change_mode = os.environ.get('VIZE_SOURCE_CHANGE_CASES','babel')
        changed = ((a['mode']=='babel-vdom' and a['kind']!='static') if change_mode=='babel' else (a['kind']=='once' and a['mode'] in ['vapor','composed-vapor'])) if change_mode != 'none' else False
        if not changed: assert_listener_output(a['output'],b['output'],a['count'],a['kind'],a['mode'])
    a = [statistics.median(r['samplesNs'])/r['iterations'] for r in base]
    b = [statistics.median(r['samplesNs'])/r['iterations'] for r in head]
    return {'count':base[0]['count'], 'kind':base[0]['kind'], 'mode':base[0]['mode'], 'baseMedianNs':statistics.median(a), 'headMedianNs':statistics.median(b), 'pairedRatio':statistics.median([y/x for x,y in zip(a,b)]), 'baseProcessMediansNs':a, 'headProcessMediansNs':b, 'baseArenaBytes':base[0]['arenaBytes'], 'headArenaBytes':head[0]['arenaBytes']}

mixed = {'base':[], 'head':[]}
for pair in range(5):
    for role in (['base','head'] if pair%2 == 0 else ['head','base']): mixed[role].append(run(role,pair,'mixed',None))
assert all(len(p) == 36 for p in mixed['base']+mixed['head'])
(out/'summary-mixed.json').write_text(json.dumps([summarize([p[i] for p in mixed['base']], [p[i] for p in mixed['head']]) for i in range(36)],indent=2))
isolated = []
for index,reference in enumerate(mixed['base'][0]):
    selector = f"{reference['count']}:{reference['kind']}:{reference['mode']}"
    trial = {'base':[], 'head':[]}
    for pair in range(5):
        for role in (['base','head'] if pair%2 == 0 else ['head','base']):
            packet = run(role,pair,f'isolated-{index}',selector)
            assert len(packet) == 1
            trial[role].append(packet[0])
    isolated.append(summarize(trial['base'],trial['head']))
    (out/'summary-isolated.json').write_text(json.dumps(isolated,indent=2))
    print(selector,isolated[-1]['pairedRatio'],flush=True)
(out/'receipt.json').write_text(json.dumps(receipt,indent=2))
