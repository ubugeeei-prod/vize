"""Observer-only host initialization and durable unchanged runtime-pair capture."""
import hashlib
import json
import os
from pathlib import Path

ORIGINAL_RUNTIME_SHA = '429e480a39a80b1a9f57625e44d73a04f7c181885b84e92e5e11722ee8495048'
ORIGINAL_CASES_SHA = '9b9b4eaea928902f896295d14e43f307947353013606647bc0ddce3c628f445e'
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


def prepare(here, source, out, manifest, atomic):
    fixture = source / 'crates/vize_atelier_sfc/tests/fixtures/options-binding-priority'
    original = (fixture / 'runtime.mjs').read_bytes()
    corrected = (here / 'runtime.mjs').read_bytes()
    cases = (fixture / 'cases.json').read_bytes()
    assert digest(original) == ORIGINAL_RUNTIME_SHA
    assert digest(cases) == ORIGINAL_CASES_SHA
    assert original_runtime(corrected.decode()).encode() == original
    directory = out / 'runtime-bridge'
    assert not directory.exists()
    directory.mkdir()
    files = {'runtime.mjs': corrected, 'original-runtime.mjs': original, 'cases.json': cases}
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
