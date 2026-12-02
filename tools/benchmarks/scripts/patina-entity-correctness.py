"""Prove the precise prior regression, then require the repaired controls."""

import json
import os
import pathlib
import re
import shutil
import subprocess

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root / 'patina-entity-correctness'
out.mkdir()
source = root / 'measurement-source'
subprocess.run(['git', 'clone', '--no-hardlinks', str(root / 'head'), str(source)], check=True, capture_output=True)
receipt = {'driver': os.environ['GITHUB_SHA'], 'rustc': subprocess.check_output(['rustc', '-Vv'], text=True), 'roles': {}}
oracle = pathlib.Path(os.environ['RUNNER_TEMP']) / 'patina-entity-vue-oracle'
argv = ['npm', 'install', '--prefix', str(oracle), '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact', '@vue/compiler-dom@3.5.35', '@vue/compiler-ssr@3.5.35']
child = subprocess.run(argv, capture_output=True, text=True)
(out / 'oracle-install.stdout.txt').write_text(child.stdout)
(out / 'oracle-install.stderr.txt').write_text(child.stderr)
assert child.returncode == 0, child.stderr[-8000:]
generator = root / 'tools/benchmarks/scripts/patina-entity-vue-oracle.cjs'
generated = out / 'independent-vue-reference.json'
child = subprocess.run(['node', str(generator), str(generated)], env=dict(os.environ, VIZE_ENTITY_ORACLE_DIR=str(oracle)), capture_output=True, text=True)
(out / 'oracle-generation.stdout.txt').write_text(child.stdout)
(out / 'oracle-generation.stderr.txt').write_text(child.stderr)
assert child.returncode == 0, child.stderr[-8000:]
shutil.copy2(oracle / 'package-lock.json', out / 'oracle-package-lock.json')
shutil.copy2(generator, out / generator.name)
assert generated.read_bytes() == (root / 'head/davinci/vize_l4/tests/fixtures/complete-entities-vue-3.5.35.json').read_bytes(), 'independent pinned compiler fixture changed'
receipt['oracle'] = {'node': subprocess.check_output(['node', '--version'], text=True).strip(), 'installArgv': argv, 'compiler': json.loads(generated.read_text())['compiler']}
target = pathlib.Path(os.environ['RUNNER_TEMP']) / 'entity-correctness-target'
test_name = 'linter::engine::standalone::tests::standalone_complete_named_expansions_preserve_packets'
for role in ['before', 'head']:
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root / role, text=True).strip()
    subprocess.run(['git', 'checkout', '--detach', '--force', revision], cwd=source, check=True, capture_output=True)
    subprocess.run(['git', 'clean', '-ffd'], cwd=source, check=True, capture_output=True)
    assert not subprocess.check_output(['git', 'status', '--porcelain'], cwd=source, text=True)
    receipt['roles'][role] = {'revision': revision, 'commands': []}
    cases = [('packet', 'vize_patina', test_name, True)]
    if role == 'head':
        cases += [('text-content', 'vize_patina', 'markup::node::tests::', False), ('all-named-references', 'vize_l4', 'targets::dom::artifact::entity::tests::', False)]
    for label, package, test_filter, exact in cases:
        argv = ['cargo', 'test', '--locked', '--profile', 'ci-opt', '-p', package, '--lib', test_filter, '--']
        if exact:
            argv.append('--exact')
        argv.append('--nocapture')
        print(role, label, revision, flush=True)
        child = subprocess.run(argv, cwd=source, env=dict(os.environ, CARGO_TARGET_DIR=str(target)), capture_output=True, text=True)
        (out / (role + '-' + label + '.stdout.txt')).write_text(child.stdout)
        (out / (role + '-' + label + '.stderr.txt')).write_text(child.stderr)
        receipt['roles'][role]['commands'].append({'label': label, 'argv': argv, 'returncode': child.returncode})
        (out / 'receipt.json').write_text(json.dumps(receipt, indent=2))
        if role == 'before':
            assert child.returncode == 101, child.stderr[-8000:]
            assert re.search(r'test result: FAILED\. 0 passed; 1 failed;', child.stdout), child.stdout[-8000:]
            assert 'Duplicate class name' in child.stderr and 'fj' in child.stderr, child.stderr[-8000:]
        else:
            assert child.returncode == 0, child.stdout[-8000:] + child.stderr[-8000:]
            assert re.search(r'test result: ok\. [1-9][0-9]* passed;', child.stdout), child.stdout[-8000:]
        print(child.stdout[-2000:], flush=True)
