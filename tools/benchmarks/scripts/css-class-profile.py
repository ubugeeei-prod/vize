import hashlib
import json
import os
import pathlib
import platform
import re
import shutil
import statistics
import subprocess

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root / 'css-class-performance'
out.mkdir()
script = root / 'tools/benchmarks/scripts'
receipt = {'driver': os.environ['GITHUB_SHA'], 'roles': {}, 'processes': []}
darwin = platform.system() == 'Darwin'
paths = []
head = root / 'head'
corpus = root / os.environ.get('VIZE_CSS_CORPUS_DIR','head')
receipt['corpusRevision'] = subprocess.check_output(['git','rev-parse','HEAD'],cwd=corpus,text=True).strip()
for suffix in ['css']:
    paths += subprocess.check_output(['rg', '--files', '--hidden', '--no-ignore', 'node_modules/.pnpm', '-g', '*.' + suffix], cwd=corpus, text=True).splitlines()
for directory in ['tests/_fixtures', 'tests/fixtures', 'crates', 'playground', 'examples', 'npm']:
    if not (corpus/directory).exists():
        continue
    search = subprocess.run(['rg', '--files', '--hidden', '--no-ignore', directory, '-g', '*.vue'], cwd=corpus, capture_output=True, text=True)
    assert search.returncode in [0, 1], search.stderr
    found = search.stdout.splitlines()
    paths += [p for p in found if 'node_modules' not in pathlib.Path(p).parts]
paths = sorted(set(paths))
manifest = out / 'manifest.json'
manifest.write_text(json.dumps([str(corpus/p) for p in paths]))
receipt['inputs'] = [{'path': p, 'sha256': hashlib.sha256((corpus/p).read_bytes()).hexdigest(), 'bytes': (corpus/p).stat().st_size} for p in paths]
receipt['manifestSha256'] = hashlib.sha256(manifest.read_bytes()).hexdigest()
receipt['oldRevision'] = '8bc648f550168822d433458e4314b295acebb593'
receipt['observerFiles'] = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in script.glob('css-class-*.rs')}
receipt['compiler'] = subprocess.check_output(['rustc', '-Vv'], text=True)
receipt['cpu'] = subprocess.check_output(['sysctl', '-a'] if darwin else ['lscpu'], text=True)
receipt['runtime'] = subprocess.check_output(['sw_vers'] if darwin else ['ldd', '--version'], text=True)

for role in ['base', 'head']:
    source = root / role
    assert not subprocess.check_output(['git', 'status', '--porcelain'], cwd=source, text=True)
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=source, text=True).strip()
    language = source / 'davinci/vize_l1/src/css/lang.rs'
    language.write_text(language.read_text() + '\n#[cfg(test)]\nmod css_class_profile;\n')
    destination = language.parent / 'lang/css_class_profile.rs'
    destination.write_bytes((script/'css-class-profile.rs').read_bytes())
    old = destination.parent / 'css_class_profile/old'
    old.mkdir(parents=True)
    (old/'classes.rs').write_bytes((script/'css-class-old-classes.rs').read_bytes())
    # The scanner's argument/body and the collector are frozen from the original
    # revision. Only imports and visibility adapt them to this test-only module.
    (old/'scanner.rs').write_text((script/'css-class-old-scanner.rs').read_text().replace('pub(super) fn authored_classes', 'pub(crate) fn authored_classes'))
    env = dict(os.environ, CARGO_TARGET_DIR=os.environ['RUNNER_TEMP']+'/css-class-'+role)
    argv = ['cargo', 'test', '--locked', '--profile', 'ci-opt', '-p', 'vize_l1', '--lib', '--no-run', '--message-format=json-render-diagnostics']
    child = subprocess.run(argv, cwd=source, env=env, capture_output=True, text=True)
    (out/(role+'-build.stdout.jsonl')).write_text(child.stdout)
    (out/(role+'-build.stderr.txt')).write_text(child.stderr)
    assert child.returncode == 0, child.stderr[-8000:]
    artifacts = [json.loads(line) for line in child.stdout.splitlines()]
    built = [a for a in artifacts if a.get('reason') == 'compiler-artifact' and a.get('target', {}).get('name') == 'vize_l1' and a.get('executable')]
    assert len(built) == 1
    a = built[0]
    assert not a['profile']['debug_assertions'] and 'profiling' not in a['features']
    binary = pathlib.Path(a['executable'])
    receipt['roles'][role] = {'revision':revision,'argv':argv,'binary':str(binary),'sha256':hashlib.sha256(binary.read_bytes()).hexdigest(),'profile':a['profile'],'features':a['features']}
    child = subprocess.run([str(binary), 'css::', '--skip', 'css_class_profile', '--nocapture'], cwd=source, capture_output=True, text=True)
    (out/(role+'-css-tests.stdout.txt')).write_text(child.stdout)
    (out/(role+'-css-tests.stderr.txt')).write_text(child.stderr)
    assert child.returncode == 0, child.stderr[-8000:]

def run(role, reader, dataset, pair, profiler=None):
    label = f'{role}-{reader}-{dataset}-{pair}'
    packet = out/(label+'.json')
    env = dict(os.environ, VIZE_CSS_MANIFEST=str(manifest), VIZE_CSS_OUTPUT=str(packet), VIZE_CSS_ACTION='timing', VIZE_CSS_READER=reader, VIZE_CSS_DATASET=dataset, VIZE_CSS_PASSES='20')
    binary = receipt['roles'][role]['binary']
    argv = [binary, '--exact', 'css::lang::css_class_profile::css_class_profile', '--ignored', '--nocapture']
    if profiler == 'perf':
        argv = [os.environ['PERF_BIN'], 'stat', '-x,', '-e', 'instructions:u', '-o', str(out/(label+'.perf.txt')), '--'] + argv
    elif profiler == 'callgrind':
        env['VIZE_CSS_PASSES'] = '1'
        argv = ['valgrind', '--tool=callgrind', '--cache-sim=no', '--callgrind-out-file='+str(out/(label+'.callgrind.out'))] + argv
    memory = out/(label+'.rss.txt')
    argv = ['/usr/bin/time', *(['-l'] if darwin else ['-f', '%M']), '-o', str(memory)] + argv
    child = subprocess.run(argv, cwd=root/role, env=env, capture_output=True, text=True)
    (out/(label+'.stderr.txt')).write_text(child.stderr)
    measurement = memory.read_text()
    if darwin:
        rss = re.search(r'^\s*(\d+)\s+maximum resident set size$', measurement, re.M)
        assert rss, measurement
        max_rss = int(rss.group(1)) / 1024
    else:
        max_rss = int(measurement.splitlines()[-1])
    process = {'role':role,'reader':reader,'dataset':dataset,'pair':pair,'profiler':profiler,'status':child.returncode,'maxRssKiB':max_rss}
    if darwin:
        counter = re.search(r'^\s*(\d+)\s+instructions retired$', measurement, re.M)
        process['retiredInstructions'] = int(counter.group(1)) if counter else None
    receipt['processes'].append(process)
    if profiler == 'perf' and child.returncode:
        return None
    assert child.returncode == 0, child.stderr[-8000:]
    return json.loads(packet.read_text()) | process

for role in ['base', 'head']:
    packet = out/(role+'-parity.json')
    env = dict(os.environ, VIZE_CSS_MANIFEST=str(manifest), VIZE_CSS_OUTPUT=str(packet), VIZE_CSS_ACTION='parity')
    child = subprocess.run([receipt['roles'][role]['binary'],'--exact','css::lang::css_class_profile::css_class_profile','--ignored','--nocapture'], env=env, capture_output=True, text=True)
    (out/(role+'-parity.stderr.txt')).write_text(child.stderr)
    assert child.returncode == 0, child.stderr[-8000:]
a = json.loads((out/'base-parity.json').read_text())
b = json.loads((out/'head-parity.json').read_text())
assert a == b, 'all original source, selected/full facts and old-reference observations must match'
receipt['parity'] = {'cssBlocks':len(a['styles']),'byteBoundaryCases':len(a['byteBoundaries']),'oldDifferences':sum(r['old'] != r['selected'] for r in a['styles'])}
samples = []
for dataset in ['standalone-css', 'vue-css']:
    for pair in range(5):
        roles = [('base','selected'),('head','old'),('head','full'),('head','selected')]
        if pair % 2:
            roles.reverse()
        for role, reader in roles:
            samples.append(run(role, reader, dataset, pair))
    if not darwin:
        for role,reader in [('base','selected'),('head','old'),('head','full'),('head','selected')]:
            run(role,reader,dataset,'instructions','perf')
            run(role,reader,dataset,'instrumented','callgrind')
(out/'samples.json').write_text(json.dumps(samples,indent=2))
summary = []
for dataset in ['standalone-css','vue-css']:
    for role,reader in [('base','selected'),('head','old'),('head','full'),('head','selected')]:
        selected = [s for s in samples if (s['role'],s['reader'],s['dataset']) == (role,reader,dataset)]
        summary.append({'role':role,'reader':reader,'dataset':dataset,'files':selected[0]['files'],'passes':20,'elapsedNs':[s['elapsedNs'] for s in selected],'minNs':min(s['elapsedNs'] for s in selected),'medianNs':statistics.median(s['elapsedNs'] for s in selected),'maxRssKiB':[s['maxRssKiB'] for s in selected]})
(out/'summary.json').write_text(json.dumps(summary,indent=2))
(out/'receipt.json').write_text(json.dumps(receipt,indent=2))
print(json.dumps(summary,indent=2))
if not darwin and any(
    next(r['minNs'] for r in summary if (r['role'],r['reader'],r['dataset']) == ('head','selected',dataset))
    > next(r['minNs'] for r in summary if (r['role'],r['reader'],r['dataset']) == ('head','old',dataset))
    for dataset in ['standalone-css','vue-css']
):
    receipt['cpuProfiles'] = []
    for reader in ['old','full','selected']:
        prefix = out/('cpu-'+reader)
        env = dict(os.environ,VIZE_CSS_MANIFEST=str(manifest),VIZE_CSS_OUTPUT=str(prefix.with_suffix('.json')),VIZE_CSS_ACTION='timing',VIZE_CSS_READER=reader,VIZE_CSS_DATASET='standalone-css',VIZE_CSS_PASSES='100')
        command = [receipt['roles']['head']['binary'],'--exact','css::lang::css_class_profile::css_class_profile','--ignored','--nocapture']
        argv = [os.environ['PERF_BIN'],'record','-e','cpu-clock','-F','499','--call-graph','dwarf,8192','-o',str(prefix.with_suffix('.data')),'--',*command]
        child = subprocess.run(argv,cwd=head,env=env,capture_output=True,text=True)
        prefix.with_suffix('.stderr.txt').write_text(child.stderr)
        receipt['cpuProfiles'].append({'reader':reader,'argv':argv,'status':child.returncode})
        if child.returncode == 0:
            report = subprocess.run([os.environ['PERF_BIN'],'report','--stdio','--no-children','--percent-limit','0.5','--sort','symbol,dso','-i',str(prefix.with_suffix('.data'))],capture_output=True,text=True)
            prefix.with_suffix('.report.txt').write_text(report.stdout+report.stderr)
        argv = [os.environ['PERF_BIN'],'stat','-x,','-e','cycles:u,instructions:u,branches:u,branch-misses:u,cache-references:u,cache-misses:u,page-faults','-o',str(prefix.with_suffix('.counters.txt')),'--',*command]
        child = subprocess.run(argv,cwd=head,env=env,capture_output=True,text=True)
        prefix.with_suffix('.counter-stderr.txt').write_text(child.stderr)
        receipt['cpuProfiles'].append({'reader':reader,'argv':argv,'status':child.returncode})
    (out/'receipt.json').write_text(json.dumps(receipt,indent=2))

receipt['instructionMetric'] = 'darwin-time-l-instructions-retired' if darwin else 'linux-perf-instructions:u'
receipt['retiredUserInstructions'] = {}
for role,reader in [('base','selected'),('head','old'),('head','full'),('head','selected')]:
    for dataset in ['standalone-css','vue-css']:
        if darwin:
            counts = [s['retiredInstructions'] for s in samples if (s['role'],s['reader'],s['dataset']) == (role,reader,dataset)]
            receipt['retiredUserInstructions'][f'{role}:{reader}:{dataset}'] = counts
            continue
        path = out/f'{role}-{reader}-{dataset}-instructions.perf.txt'
        lines = [line for line in path.read_text().splitlines() if ',instructions:u,' in line]
        raw = lines[0].split(',')[0].strip() if lines else ''
        receipt['retiredUserInstructions'][f'{role}:{reader}:{dataset}'] = int(raw) if raw.isdigit() else None
(out/'receipt.json').write_text(json.dumps(receipt,indent=2))
if darwin:
    replay = out/'replay'
    replay.mkdir()
    for role in ['base','head']:
        shutil.copy2(receipt['roles'][role]['binary'], replay/(role+'-css-observer'))
    for path in paths:
        destination = replay/'corpus'/path
        destination.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(corpus/path,destination)
    (replay/'paths.json').write_text(json.dumps(paths,indent=2))
counts = [value for values in receipt['retiredUserInstructions'].values() for value in (values if isinstance(values,list) else [values])]
assert all(value is not None and value > 1_000_000 for value in counts), 'CI_PMU_UNAVAILABLE: absent or implausibly small counters cannot qualify the retired-instruction condition; all functional and timing evidence is retained'
