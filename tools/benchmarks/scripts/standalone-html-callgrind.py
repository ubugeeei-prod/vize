"""Diagnostic instruction attribution; never used as a wall-time waiver."""

import hashlib
import json
import os
import pathlib
import shutil
import subprocess

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
head = root / 'head'
out = root / 'standalone-html-instructions'
out.mkdir()
receipt = {'driver': os.environ['GITHUB_SHA'], 'roles': {}, 'inputs': []}
paths = []
for raw in subprocess.check_output(['git', 'ls-files', '-z'], cwd=head).split(b'\0'):
    if not raw.endswith((b'.html', b'.html.txt')):
        continue
    relative = raw.decode()
    path = head / relative
    if not path.is_file():
        continue
    data = path.read_bytes()
    try:
        data.decode('utf-8')
    except UnicodeDecodeError:
        assert relative == 'tests/_fixtures/differential/lint/oxlint-original-html-operation-7903/InvalidUtf8.html'
        receipt['nonStringInput'] = {'path': relative, 'sha256': hashlib.sha256(data).hexdigest()}
        continue
    paths.append(str(path))
    receipt['inputs'].append({'path': relative, 'sha256': hashlib.sha256(data).hexdigest()})
assert len(paths) == 143
input_manifest = out / 'manifest.json'
input_manifest.write_text(json.dumps(paths))
observer = root / 'tools/benchmarks/scripts/standalone-html-profile.rs'
public_observer = observer.read_text().replace('use super::Linter;', 'use vize_patina::Linter;').replace('crate::preset::LintPreset', 'vize_patina::LintPreset')
public_observer = public_observer.replace('#[test]\n#[ignore = "complete original HTML public-entry packets and paired timings"]\nfn standalone_html_profile()', 'fn main()')
assert 'fn main()' in public_observer and '#[test]' not in public_observer
receipt['publicObserverSha256'] = hashlib.sha256(public_observer.encode()).hexdigest()
receipt['rustc'] = subprocess.check_output(['rustc', '-Vv'], text=True)
receipt['valgrind'] = subprocess.check_output(['valgrind', '--version'], text=True)
receipt['cpu'] = subprocess.check_output(['lscpu'], text=True)
source = root / 'measurement-source'
subprocess.run(['git', 'clone', '--no-hardlinks', str(head), str(source)], check=True, capture_output=True)
target = pathlib.Path(os.environ['RUNNER_TEMP']) / 'standalone-html-target'
for role in ['base', 'head']:
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root / role, text=True).strip()
    subprocess.run(['git', 'checkout', '--detach', '--force', revision], cwd=source, check=True, capture_output=True)
    subprocess.run(['git', 'clean', '-ffd'], cwd=source, check=True, capture_output=True)
    assert not subprocess.check_output(['git', 'status', '--porcelain'], cwd=source, text=True)
    # Match the normal-library consumer recipe from the frozen wall-time run.
    # These private control modules are cfg(test), so this build does not run
    # or link them. Their independently qualified controls remain separate.
    product = source / 'crates/vize_patina/src/linter/engine/standalone.rs'
    tests = product.parent / 'standalone/tests.rs'
    if role == 'base':
        tests.parent.mkdir(exist_ok=True)
        tests.write_bytes((head / 'crates/vize_patina/src/linter/engine/standalone/tests.rs').read_bytes())
        product.write_text(product.read_text() + '\n#[cfg(test)]\nmod tests;\n')
    product.write_text(product.read_text() + '\n#[cfg(test)]\nmod profile;\n')
    (product.parent / 'standalone/profile.rs').write_bytes(observer.read_bytes())
    manifest = source / 'crates/vize_patina/Cargo.toml'
    manifest.write_text(manifest.read_text() + '\n[[bench]]\nname = "html_public_entry_profile"\nharness = false\n')
    (source / 'crates/vize_patina/benches/html_public_entry_profile.rs').write_text(public_observer)
    (out / (role + '-observer.rs')).write_text(public_observer)
    (out / (role + '-recipe.patch')).write_text(subprocess.check_output(['git', 'diff'], cwd=source, text=True))
    argv = ['cargo', 'bench', '--locked', '--profile', 'ci-opt', '-p', 'vize_patina', '--bench', 'html_public_entry_profile', '--no-run', '--message-format=json-render-diagnostics']
    print('Building', role, revision, flush=True)
    child = subprocess.run(argv, cwd=source, env=dict(os.environ, CARGO_TARGET_DIR=str(target)), capture_output=True, text=True)
    (out / (role + '-build.stderr.txt')).write_text(child.stderr)
    (out / (role + '-build.stdout.jsonl')).write_text(child.stdout)
    assert child.returncode == 0, child.stderr[-8000:]
    artifacts = [item for line in child.stdout.splitlines() if (item := json.loads(line)).get('reason') == 'compiler-artifact']
    normal = [item for item in artifacts if item.get('target', {}).get('name') == 'vize_patina' and 'lib' in item['target']['kind'] and not item.get('profile', {}).get('test')]
    built = [item for item in artifacts if item.get('target', {}).get('name') == 'html_public_entry_profile' and item.get('executable')]
    assert normal and len(built) == 1
    artifact = built[0]
    retained = pathlib.Path(os.environ['RUNNER_TEMP']) / (role + '-public-profile-binary')
    shutil.copy2(artifact['executable'], retained)
    receipt['roles'][role] = {'revision': revision, 'sha256': hashlib.sha256(retained.read_bytes()).hexdigest(), 'argv': argv, 'profile': artifact['profile'], 'features': artifact['features'], 'normalLibraryProfile': normal[-1]['profile'], 'normalLibraryFeatures': normal[-1]['features']}
    shutil.rmtree(target)
    packet = out / (role + '-packet.json')
    counts = out / (role + '.callgrind')
    argv = ['valgrind', '--tool=callgrind', '--cache-sim=no', '--branch-sim=no', '--callgrind-out-file=' + str(counts), str(retained)]
    child = subprocess.run(argv, cwd=source, env=dict(os.environ, VIZE_HTML_MANIFEST=str(input_manifest), VIZE_HTML_OUTPUT=str(packet), VIZE_HTML_PRESET='default', VIZE_HTML_GROUP='small'), capture_output=True, text=True)
    (out / (role + '-callgrind.stdout.txt')).write_text(child.stdout)
    (out / (role + '-callgrind.stderr.txt')).write_text(child.stderr)
    assert child.returncode == 0, child.stderr[-8000:]
    for inclusive in [False, True]:
        annotated = subprocess.check_output(['callgrind_annotate', '--auto=no', '--threshold=99', '--inclusive=' + ('yes' if inclusive else 'no'), str(counts)], text=True)
        (out / (role + ('-inclusive' if inclusive else '-self') + '.txt')).write_text(annotated)
    receipt['roles'][role]['callgrindArgv'] = argv
    receipt['roles'][role]['files'] = json.loads(packet.read_text())['files']
base = json.loads((out / 'base-packet.json').read_text())
head_packet = json.loads((out / 'head-packet.json').read_text())
assert base['packets'] == head_packet['packets'], 'diagnostic packet drift under profiler'
assert base['files'] == head_packet['files'] == 142
(out / 'receipt.json').write_text(json.dumps(receipt, indent=2))
print('Exact public packets retained for', base['files'], 'small files; instruction attribution is diagnostic only.', flush=True)
