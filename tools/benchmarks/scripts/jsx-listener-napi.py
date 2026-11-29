import hashlib, json, os, pathlib, shutil, statistics, subprocess, time
from jsx_listener_output import assert_listener_output

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root / 'napi-measurements'
out.mkdir()
observer = root / 'tools/benchmarks/scripts/jsx-listener-napi.cjs'
receipt = {'workflowSha': os.environ['GITHUB_SHA'], 'observerSha256': hashlib.sha256(observer.read_bytes()).hexdigest(), 'roles': {}, 'processes': []}
receipt['node'] = subprocess.check_output(['node', '--version'], text=True)
receipt['rustc'] = subprocess.check_output(['rustc', '-Vv'], text=True)
receipt['cpu'] = subprocess.check_output(['lscpu'], text=True)
receipt['glibc'] = subprocess.check_output(['ldd', '--version'], text=True)
receipt['allocatorEnvironment'] = {key: os.environ.get(key) for key in ['GLIBC_TUNABLES', 'MALLOC_TRIM_THRESHOLD_', 'MALLOC_ARENA_MAX', 'MALLOC_MMAP_THRESHOLD_']}
for role in ['base', 'head']:
    source = root / role
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=source, text=True).strip()
    assert subprocess.check_output(['git', 'status', '--porcelain'], cwd=source, text=True) == ''
    target = pathlib.Path(os.environ['RUNNER_TEMP']) / ('jsx-napi-' + role)
    env = dict(os.environ, CARGO_TARGET_DIR=str(target))
    argv = ['cargo', 'build', '--locked', '--profile', 'ci-opt', '-p', 'vize_vitrine', '--features', 'napi,legacy', '--message-format=json-render-diagnostics']
    build = subprocess.run(argv, cwd=source, env=env, capture_output=True, text=True, timeout=1800)
    (out / (role + '-build.stdout.jsonl')).write_text(build.stdout)
    (out / (role + '-build.stderr.txt')).write_text(build.stderr)
    assert build.returncode == 0, build.stderr[-6000:]
    artifacts = [json.loads(line) for line in build.stdout.splitlines()]
    built = [row for row in artifacts if row.get('reason') == 'compiler-artifact' and row.get('target', {}).get('name') == 'vize_vitrine' and 'cdylib' in row.get('target', {}).get('crate_types', [])]
    assert len(built) == 1
    binary = pathlib.Path(next(path for path in built[0]['filenames'] if path.endswith('.so')))
    image = out / (role + '.node')
    shutil.copyfile(binary, image)
    receipt['roles'][role] = {'revision': revision, 'binary': str(image), 'sha256': hashlib.sha256(image.read_bytes()).hexdigest(), 'bytes': image.stat().st_size, 'argv': argv, 'features': built[0]['features'], 'profile': built[0]['profile']}
    assert not built[0]['profile']['debug_assertions']
    assert 'profiling' not in built[0]['features']

def run(role, pair, prefix, selector):
    path = out / f'{prefix}-{role}-{pair}.json'
    env = dict(os.environ, VIZE_LISTENER_NATIVE=receipt['roles'][role]['binary'], VIZE_LISTENER_PROFILE=str(path))
    if selector is not None: env['VIZE_LISTENER_FILTER'] = selector
    else: env.pop('VIZE_LISTENER_FILTER', None)
    started = time.monotonic_ns()
    child = subprocess.run(['node', str(observer)], env=env, capture_output=True, text=True, timeout=180)
    receipt['processes'].append({'prefix': prefix, 'selector': selector, 'pair': pair, 'role': role, 'elapsedNs': time.monotonic_ns() - started, 'status': child.returncode})
    path.with_suffix('.stderr.txt').write_text(child.stderr)
    assert child.returncode == 0, child.stderr
    return json.loads(path.read_text())

def summarize(base, head):
    for a, b in zip(base, head):
        assert (a['source'], a['kind'], a['mode'], a['iterations']) == (b['source'], b['kind'], b['mode'], b['iterations'])
        # The independent underscore fix leaves every CamelCase/once control
        # in this observer unchanged, including arbitrary Vapor listener values.
        assert_listener_output(a['output'],b['output'],a['count'],a['kind'],a['mode'])
    a = [statistics.median(row['samplesNs']) / row['iterations'] for row in base]
    b = [statistics.median(row['samplesNs']) / row['iterations'] for row in head]
    return {'count': base[0]['count'], 'kind': base[0]['kind'], 'mode': base[0]['mode'], 'baseMedianNs': statistics.median(a), 'headMedianNs': statistics.median(b), 'pairedRatio': statistics.median([y / x for x, y in zip(a, b)]), 'baseProcessMediansNs': a, 'headProcessMediansNs': b}

mixed = {'base': [], 'head': []}
for pair in range(5):
    for role in (['base', 'head'] if pair % 2 == 0 else ['head', 'base']):
        mixed[role].append(run(role, pair, 'mixed', None))
mixed_rows = [summarize([trial[i] for trial in mixed['base']], [trial[i] for trial in mixed['head']]) for i in range(27)]
(out / 'summary-mixed.json').write_text(json.dumps(mixed_rows, indent=2))
rows = []
for index, reference in enumerate(mixed['base'][0]):
    selector = f"{reference['count']}:{reference['kind']}:{reference['mode']}"
    trial = {'base': [], 'head': []}
    for pair in range(5):
        for role in (['base', 'head'] if pair % 2 == 0 else ['head', 'base']):
            packet = run(role, pair, f'isolated-{index}', selector)
            assert len(packet) == 1
            trial[role].append(packet[0])
    rows.append(summarize(trial['base'], trial['head']))
    (out / 'summary-isolated.json').write_text(json.dumps(rows, indent=2))
    print(selector, rows[-1]['pairedRatio'], flush=True)
(out / 'receipt.json').write_text(json.dumps(receipt, indent=2))
