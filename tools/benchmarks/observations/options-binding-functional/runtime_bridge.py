"""Observer-only host initialization and durable unchanged runtime-pair capture."""
import hashlib
import json
import os
from pathlib import Path

ORIGINAL_RUNTIME_SHA = '429e480a39a80b1a9f57625e44d73a04f7c181885b84e92e5e11722ee8495048'
ORIGINAL_CASES_SHA = '9b9b4eaea928902f896295d14e43f307947353013606647bc0ddce3c628f445e'
TYPED_RUNTIME_SHA = '2017eafd244ccdea32dbcb0450e1e0aa369d3bf623fc06c59d47569a9fbb5793'
REFERENCE_RUNTIME_SHA = 'b3dba9f6dfa33c89308c57360b953a2e70e0f56cb712ab101ae5b804049e17d5'
CAPTURE_SETUP = '''
// This observer writes the complete pair before either assertion can fail.
const capturePath = process.env.VIZE_OPTIONS_BINDING_PAIR_CAPTURE;
assert.ok(capturePath, "an isolated pair capture path is required");
const captureFd = fs.openSync(capturePath, "wx", 0o600);
const capture = (row) => {
  fs.writeFileSync(captureFd, JSON.stringify(row) + "\\n");
  fs.fsyncSync(captureFd);
};
capture({ type: "started", expectedPairs: spec.cases.length * 2 });'''
CAPTURE_PAIR = '''
    capture({ type: "pair", id: entry.id, context, expected, original, compiled });'''
CAPTURE_FINISH = '''capture({ type: "complete", pairs: results.length });
fs.closeSync(captureFd);
'''


def digest(data):
    return hashlib.sha256(data).hexdigest()


def original_runtime(corrected):
    for insertion in [CAPTURE_SETUP, CAPTURE_PAIR, CAPTURE_FINISH]:
        assert corrected.count(insertion) == 1, 'runtime capture protocol changed'
        corrected = corrected.replace(insertion, '')
    host = 'createElement: (tag) => make(tag, ""),'
    assert corrected.count(host) == 1, 'only element initialization may change'
    return corrected.replace(host, 'createElement: (tag) => make(tag),')


def inject_capture(erased):
    anchors = [
        ('const require = createRequire(', CAPTURE_SETUP + '\n'),
        ('    assert.deepEqual(\n      original.tree,', CAPTURE_PAIR + '\n'),
        ('process.stdout.write(JSON.stringify({ vueVersion:', CAPTURE_FINISH),
    ]
    corrected = erased
    for anchor, insertion in anchors:
        assert corrected.count(anchor) == 1, 'typed runtime capture anchor changed'
        assert insertion not in corrected, 'typed runtime already contains capture'
        corrected = corrected.replace(anchor, insertion + anchor, 1)
    restored = corrected
    for _, insertion in anchors:
        assert restored.count(insertion) == 1
        restored = restored.replace(insertion, '', 1)
    assert restored == erased, 'capture insertion changed the actual Node-erased program'
    return corrected


def prepare(here, source, out, manifest, atomic, command, environment):
    fixture = source / 'crates/vize_atelier_sfc/tests/fixtures/options-binding-priority'
    typed = (fixture / 'runtime.ts').read_bytes()
    reference = (here / 'runtime-reference.mjs.txt').read_bytes()
    # The old complete judge and failed host remain immutable authority. They
    # are retained, never substituted for the actual source's erased program.
    original = original_runtime((here / 'runtime.mjs').read_text()).encode()
    cases = (fixture / 'cases.json').read_bytes()
    assert digest(typed) == TYPED_RUNTIME_SHA
    assert digest(reference) == REFERENCE_RUNTIME_SHA
    assert digest(original) == ORIGINAL_RUNTIME_SHA
    assert digest(cases) == ORIGINAL_CASES_SHA
    manifest['typedRuntimeSourceBeforeErasure'] = {
        'path': str(fixture / 'runtime.ts'), 'sha256': digest(typed), 'bytes': len(typed),
        'referenceSha256': digest(reference), 'legacyJudgeSha256': digest(original),
    }
    atomic(out / 'manifest.json', manifest)
    report = json.loads(command('typed-runtime-erasure', [
        manifest['toolchain']['node']['executable'], here / 'runtime_erasure.mjs',
        fixture / 'runtime.ts', here / 'runtime-reference.mjs.txt', out / 'vue-provider',
    ], env=environment, timeout=60))
    assert set(report) == {'schema','nodeVersion','nodeExecutable','nodeExecutableSha256','typedSha256','referenceSha256','erasedSha256','erased','proof','parser','controls'}
    assert report['schema'] == 'vize.options-runtime-erasure.v1' and report['nodeVersion'] == 'v24.14.0'
    assert report['nodeExecutable'] == manifest['toolchain']['node']['executable']
    assert report['nodeExecutableSha256'] == manifest['toolchain']['node']['executableSha256']
    assert report['typedSha256'] == TYPED_RUNTIME_SHA and report['referenceSha256'] == REFERENCE_RUNTIME_SHA
    assert type(report['erased']) is str and digest(report['erased'].encode()) == report['erasedSha256']
    assert type(report['proof']['executableTokens']) is int and report['proof']['executableTokens'] == 1078
    assert report['controls']['positive'] == 3 and report['controls']['refusals'] == 16
    assert report['parser'] == report['controls']['parser'] and report['parser']['version'] == '7.29.17'
    for record in [report['parser']['executable'], report['parser']['manifest']]:
        assert Path(record['path']).resolve().is_relative_to((out / 'vue-provider').resolve())
        assert digest(Path(record['path']).read_bytes()) == record['sha256']
    erased = report.pop('erased').encode()
    manifest['typedRuntimeErasure'] = report
    atomic(out / 'manifest.json', manifest)
    corrected = inject_capture(erased.decode()).encode()
    directory = out / 'runtime-bridge'
    assert not directory.exists()
    directory.mkdir()
    files = {
        'runtime.mjs': corrected, 'runtime.ts': typed, 'erased-runtime.mjs': erased,
        'runtime-reference.mjs': reference, 'original-runtime.mjs': original, 'cases.json': cases,
    }
    manifest['runtimeInputDirectory'] = str(directory)
    manifest['runtimeInputFilesBefore'] = [
        {'path': str(directory / name), 'sha256': digest(data), 'bytes': len(data), 'mode': 0o444}
        for name, data in files.items()
    ]
    atomic(out / 'manifest.json', manifest)
    for name, data in files.items():
        temporary = directory / (name + '.writing')
        with temporary.open('xb') as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        temporary.chmod(0o444)
        temporary.replace(directory / name)
    return directory / 'runtime.mjs'


def verify_inputs(manifest):
    if 'typedRuntimeErasure' in manifest:
        erasure = manifest['typedRuntimeErasure']
        assert digest(Path(erasure['nodeExecutable']).read_bytes()) == erasure['nodeExecutableSha256']
        for record in [erasure['parser']['executable'], erasure['parser']['manifest']]:
            assert digest(Path(record['path']).read_bytes()) == record['sha256']
    if 'runtimeInputDirectory' in manifest:
        directory = Path(manifest['runtimeInputDirectory'])
        assert directory.is_dir() and not directory.is_symlink() and directory.resolve() == directory
    for record in manifest.get('runtimeInputFilesBefore', []):
        path = Path(record['path'])
        assert path.is_file() and not path.is_symlink()
        assert path.stat().st_mode & 0o777 == record['mode']
        assert digest(path.read_bytes()) == record['sha256'], 'runtime input changed'


def validate_pairs(path, report, spec, exact):
    rows = [json.loads(line) for line in path.read_text().splitlines()]
    count = len(spec['cases']) * 2
    assert len(rows) >= 2, 'missing runtime start/completion receipt'
    exact(rows[0], {'type': 'started', 'expectedPairs': count})
    exact(rows[-1], {'type': 'complete', 'pairs': count})
    pairs = rows[1:-1]
    assert len(pairs) == len(report['results']) == count
    expected_order = [(case, context) for case in spec['cases'] for context in ['root', 'child']]
    for pair, published, (case, context) in zip(pairs, report['results'], expected_order):
        assert set(pair) == {'type', 'id', 'context', 'expected', 'original', 'compiled'}
        exact(pair['type'], 'pair')
        exact(pair['id'], case['id'])
        exact(pair['context'], context)
        expected = case.get('childVueTree', case['vueTree']) if context == 'child' else case['vueTree']
        exact(pair['expected'], expected)
        exact(pair['original']['tree'], expected)
        exact(pair['compiled'], pair['original'])
        exact(published, {key: pair[key] for key in ['id', 'context', 'original', 'compiled']})
    return count
