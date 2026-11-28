from pathlib import Path
import json
import os
import shutil
import statistics
import sys
sys.dont_write_bytecode = True
from vite_source_pair_runtime import Runtime, sha, tree

prepared_path = Path(sys.argv[1]).resolve()
prepared = json.loads(prepared_path.read_text())
root = Path(prepared['consumer'])
output = prepared_path.parent / 'receipts'
runtime = Runtime(output)
node = shutil.which('node')
assert node and sys.platform == 'linux'
assert tree(Path(__file__).resolve().parent) == prepared['harness']
script_root = Path(__file__).resolve().parent
orders = [['base', 'head', 'head-control', 'base-control'], ['head', 'base-control', 'base', 'head-control'],
          ['base-control', 'head-control', 'head', 'base'], ['head-control', 'base', 'base-control', 'head']]
records, observed, micro_records = [], [], []
status = {'source': prepared['source'], 'state': 'RUNNING', 'performanceAcceptance': 'NONE; continuation gates are not equivalence proofs', 'stages': []}
plugin = root / 'node_modules/@vizejs/vite-plugin/dist'


def save():
    (output / 'result.json').write_text(json.dumps({'status': status, 'records': records,
        'observed': observed, 'micro': micro_records, 'processes': runtime.rows}, indent=2) + '\n')


def install(role):
    image = prepared['variants'][role]
    assert tree(image['directory']) == image['files']
    assert not plugin.is_symlink()
    shutil.rmtree(plugin)
    shutil.copytree(image['directory'], plugin)
    assert tree(plugin) == image['files']


def caches():
    for name in ['.vize', '.vite']:
        cache = root / 'node_modules' / name
        assert not cache.is_symlink()
        shutil.rmtree(cache, ignore_errors=True)


def generate(mode, modules, context):
    runtime.run([node, 'generate.mjs', '1000', '0', mode.split('-')[0], str(modules)], root,
                f'generate-{context}-{mode}-{modules}', measured=False)
    if mode == 'inline-absolute':
        app = root / 'src/app.ts'
        app.write_text(app.read_text().replace('from "./components/', 'from ' + json.dumps(str(root / 'src/components') + '/')[:-1]))
    return tree(root / 'src')


def native_vectors(tag, kind):
    stem = output / (tag + '-counts.json')
    counts = json.loads(stem.read_text())
    assert counts['token'] == prepared['native']['token']
    assert counts['classifyCalls'] == 65027 and counts['compileCalls'] == 8 and counts['compileFiles'] == 1000
    classifications_file = Path(str(stem) + '.classifications.json')
    classifications = json.loads(classifications_file.read_text())
    assert len(classifications) == counts['uniqueClassifications']
    paths_file = Path(str(stem) + '.paths.json')
    paths = json.loads(paths_file.read_text())
    assert len(paths) == len({row[0] for row in paths}) == 1000
    assert counts['resolvePathCalls'] == 2000
    assert counts['resolvePathAbsoluteCalls'] == (2000 if kind == 'inline-absolute' else 0)
    paths = sorted(paths, key=lambda row: row[0])
    canonical_file = Path(str(stem) + '.paths.canonical.json')
    canonical_file.write_text(json.dumps(paths, separators=(',', ':'), ensure_ascii=False) + '\n')
    counts.update({'classificationRows': len(classifications), 'classificationSha256': sha(classifications_file),
                   'pathRows': len(paths), 'pathSha256': sha(canonical_file)})
    return counts, classifications, paths


def label_orders():
    return [('warmup', 0, orders[0])] + [('measured', round, order) for round, order in enumerate(orders)]


def medians(rows, metric):
    return {label: statistics.median(row[metric] for row in rows if row['label'] == label and row['cohort'] == 'measured')
            for label in orders[0]}


def repeated_increases(rows):
    return {metric: min(medians(rows, metric)[label] for label in ['head', 'head-control']) >
            max(medians(rows, metric)[label] for label in ['base', 'base-control'])
            for metric in ['cpuSeconds', 'rssBytes', 'wallMs']}


def builds():
    issues = []
    for mode, modules in [('inline', 1), ('local', 1), ('barrel', 200), ('barrel', 800), ('inline-absolute', 1)]:
        inputs = generate(mode, modules, 'build')
        prior = None
        expected = None
        case = []
        for role in ['base', 'head']:
            install(role)
            caches()
            tag = f'build-{mode}-{modules}-{role}-observed'
            metrics, _ = runtime.run([node, '--import', './count-build-cache.mjs', 'node_modules/vite/bin/vite.js', 'build', '--app'],
                root, tag, {'P1_REQUEST_RECEIPT': str(output / (tag + '-counts.json'))}, observed=True)
            packet = native_vectors(tag, mode)
            if prior is not None:
                assert packet == prior, (tag, 'full Native work/classification/path payload mismatch')
            prior = packet
            hashes = tree(root / 'dist')
            if expected is not None:
                assert hashes == expected
            expected = hashes
            shutil.copytree(root / 'dist', output / (tag + '-dist'))
            observed.append({'kind': 'build', 'mode': mode, 'modules': modules, 'role': role,
                'native': packet[0], 'inputs': inputs, 'outputs': hashes, 'instrumentedResource': metrics})
            save()
        for cohort, round, order in label_orders():
            for label in order:
                install(label.split('-')[0])
                caches()
                tag = f'build-{mode}-{modules}-{cohort}-{round}-{label}'
                metrics, _ = runtime.run([node, 'node_modules/vite/bin/vite.js', 'build', '--app'], root, tag)
                assert tree(root / 'dist') == expected
                row = {'kind': 'build', 'mode': mode, 'modules': modules, 'cohort': cohort, 'round': round, 'label': label, **metrics}
                records.append(row)
                case.append(row)
                save()
        assert tree(root / 'src') == inputs
        issues.append({'mode': mode, 'modules': modules, 'repeatedIncrease': repeated_increases(case),
            'medians': {metric: medians(case, metric) for metric in ['cpuSeconds', 'rssBytes', 'wallMs']}})
    status['buildSummary'] = issues
    return not any(any(case['repeatedIncrease'].values()) for case in issues)


def dev():
    for mode, modules in [('local', 1), ('barrel', 200), ('barrel', 800)]:
        inputs = generate(mode, modules, 'dev')
        expected = None
        native_work = None
        case = []
        for cohort, round, order in [('observed', 0, ['base', 'head'])] + label_orders():
            for label in order:
                install(label.split('-')[0])
                caches()
                tag = f'dev-{mode}-{modules}-{cohort}-{round}-{label}'
                argv = [node] + (['--import', './count-native.mjs'] if cohort == 'observed' else []) + ['qualified-dev-bench.mjs', '1000']
                metrics, stdout = runtime.run(argv, root, tag, observed=cohort == 'observed')
                result = json.loads([line for line in stdout.splitlines() if line.startswith('{')][-1])
                for phase, count in [('oneComponent', 1), ('sharedType', 1000)]:
                    p = result[phase]
                    assert p['sawChange'] and p['sawRestore'] and p['clientReflects'] == count and p['ssrReflects'] == count
                    assert not p['stale']['client'] and not p['stale']['ssr']
                hashes = {'optimizerVueSha256': result['optimizerVueSha256'], **{phase: {k: result[phase][k] for k in ['clientHashes', 'ssrHashes']}
                          for phase in ['firstLoad', 'oneComponent', 'sharedType']}}
                hashes['firstLoad'].update({k: result['firstLoad'][k] for k in ['clientEntryHashes', 'ssrEntryHashes']})
                if expected is not None:
                    assert hashes == expected
                expected = hashes
                counts = {phase: result[phase]['compiles'] for phase in ['firstLoad', 'oneComponent', 'sharedType']}
                row = {'kind': 'dev', 'mode': mode, 'modules': modules, 'cohort': cohort, 'round': round, 'label': label,
                       **metrics, 'phases': {phase: {k: result[phase][k] for k in ['clientMs', 'ssrMs']}
                                            for phase in ['firstLoad', 'oneComponent', 'sharedType']}, 'startMs': result['startMs']}
                for phase in ['firstLoad', 'oneComponent', 'sharedType']:
                    for key in ['clientMs', 'ssrMs']:
                        row[phase + '.' + key] = result[phase][key]
                for phase in ['oneComponent', 'sharedType']:
                    row[phase + '.watcherMs'] = result[phase]['watcherMs']
                if cohort == 'observed':
                    for phase, calls, files in [('firstLoad', 16, 2000), ('oneComponent', 2, 2), ('sharedType', 16, 2000)]:
                        assert counts[phase]['native'] == {'calls': calls, 'files': files}
                    if native_work is not None:
                        assert counts == native_work
                    native_work = counts
                    observed.append({**row, 'native': counts, 'outputs': hashes, 'inputs': inputs})
                else:
                    records.append(row)
                    case.append(row)
                assert tree(root / 'src') == inputs
                save()
        phase_metrics = ['startMs'] + [phase + '.' + key for phase in ['firstLoad', 'oneComponent', 'sharedType'] for key in ['clientMs', 'ssrMs']] + [phase + '.watcherMs' for phase in ['oneComponent', 'sharedType']]
        phase_medians = {metric: medians(case, metric) for metric in phase_metrics}
        repeated_phase = {metric: min(values[label] for label in ['head', 'head-control']) > max(values[label] for label in ['base', 'base-control']) for metric, values in phase_medians.items()}
        status.setdefault('devSummary', []).append({'mode': mode, 'modules': modules, 'repeatedIncrease': repeated_increases(case),
            'medians': {metric: medians(case, metric) for metric in ['cpuSeconds', 'rssBytes', 'wallMs']},
            'phaseMedians': phase_medians, 'repeatedPhaseIncrease': repeated_phase})


try:
    assert tree(root / 'node_modules/@vizejs/vite-plugin/dist') == prepared['variants']['head']['files']
    for round, order in enumerate(orders):
        for label in order:
            tag = f'micro-{round}-{label}'
            _, stdout = runtime.run([node, str(script_root / 'vite-source-pair-micro.mjs'), str(prepared_path), label], root, tag, measured=False)
            row = json.loads([line for line in stdout.splitlines() if line.startswith('{')][-1])
            assert row['nativeToken'] == prepared['native']['token'] and len(row['results']) == 8
            micro_records.append(row)
            save()
    micro_cells = []
    for kind in ['direct', 'absolute', 'alias', 'package']:
        for ssr in [False, True]:
            values = {label: statistics.median(wave['ms'] for row in micro_records if row['label'] == label
                for cell in row['results'] if cell['kind'] == kind and cell['ssr'] == ssr for wave in cell['waves'] if not wave['warmup']) for label in orders[0]}
            micro_cells.append({'kind': kind, 'ssr': ssr, 'medians': values,
                'promising': max(values[v] for v in ['head', 'head-control']) <= .98 * min(values[v] for v in ['base', 'base-control'])})
    status['microSummary'] = micro_cells
    if not all(cell['promising'] for cell in micro_cells):
        status['stopReason'] = 'Micro continuation gate failed; remaining cohorts unqualified'
    elif not builds():
        status['stopReason'] = 'Repeated build increase; whole-app dev remains unqualified'
    else:
        dev()
    status['state'] = 'COMPLETE_REVIEW_REQUIRED'
except BaseException as error:
    status['state'] = 'FAILED_PARTIAL'
    status['error'] = repr(error)
    raise
finally:
    try:
        if runtime.child is not None:
            runtime.stop(runtime.child)
        install('base')
        status['allOwnChildrenExited'] = True
    finally:
        save()
