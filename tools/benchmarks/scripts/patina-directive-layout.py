"""Inspect exact default plans and return ABI; no timing acceptance here."""
import hashlib
import json
import os
import pathlib
import re
import shutil
import subprocess

root = pathlib.Path(os.environ['GITHUB_WORKSPACE'])
out = root / 'patina-directive-layout'
out.mkdir()
source = root / 'measurement-source'
subprocess.run(['git', 'clone', '--no-hardlinks', str(root / 'inline10'), str(source)], check=True, capture_output=True)
target = pathlib.Path(os.environ['RUNNER_TEMP']) / 'directive-layout-target'
observer = (root / 'tools/benchmarks/scripts/patina-directive-layout.rs').read_text()
receipt = {'driver': os.environ['GITHUB_SHA'], 'rustc': subprocess.check_output(['rustc', '-Vv'], text=True), 'roles': {}}
for role in ['base', 'inline10', 'inline16']:
    revision = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root / role, text=True).strip()
    subprocess.run(['git', 'checkout', '--detach', '--force', revision], cwd=source, check=True, capture_output=True)
    subprocess.run(['git', 'clean', '-ffd'], cwd=source, check=True, capture_output=True)
    assert not subprocess.check_output(['git', 'status', '--porcelain'], cwd=source, text=True)
    product = source / 'crates/vize_patina/src/markup/batch.rs'
    product.write_text(product.read_text() + '\n' + observer)
    (out / (role + '-test-probe.patch')).write_text(subprocess.check_output(['git', 'diff'], cwd=source, text=True))
    argv = ['cargo', 'test', '--locked', '--profile', 'ci-opt', '-p', 'vize_patina', '--lib', 'markup::batch::directive_layout_probe::record_default_plans', '--', '--exact', '--nocapture']
    print('Plan observer', role, revision, flush=True)
    child = subprocess.run(argv, cwd=source, env=dict(os.environ, CARGO_TARGET_DIR=str(target)), capture_output=True, text=True)
    (out / (role + '-plan.stdout.txt')).write_text(child.stdout)
    (out / (role + '-plan.stderr.txt')).write_text(child.stderr)
    assert child.returncode == 0, child.stdout[-8000:] + child.stderr[-8000:]
    assert re.search(r'test result: ok\. 1 passed;', child.stdout), child.stdout[-8000:]
    plans = [json.loads(line.removeprefix('PLAN ')) for line in child.stdout.splitlines() if line.startswith('PLAN ')]
    assert len(plans) == 2, child.stdout[-8000:]
    receipt['roles'][role] = {'revision': revision, 'plans': plans, 'planArgv': argv}
    print(json.dumps({'role': role, 'plans': plans}, indent=2), flush=True)
    (out / 'receipt.json').write_text(json.dumps(receipt, indent=2))
    argv = ['cargo', 'bench', '--locked', '-p', 'vize_patina', '--bench', 'davinci_markup', '--no-run', '--message-format=json-render-diagnostics']
    child = subprocess.run(argv, cwd=source, env=dict(os.environ, CARGO_TARGET_DIR=str(target)), capture_output=True, text=True)
    (out / (role + '-build.stdout.jsonl')).write_text(child.stdout)
    (out / (role + '-build.stderr.txt')).write_text(child.stderr)
    assert child.returncode == 0, child.stderr[-8000:]
    built = [item for line in child.stdout.splitlines() if (item := json.loads(line)).get('reason') == 'compiler-artifact' and item.get('target', {}).get('name') == 'davinci_markup' and item.get('executable')]
    assert len(built) == 1
    artifact = built[0]
    binary = out / (role + '-original-bench')
    shutil.copy2(artifact['executable'], binary)
    assembly = subprocess.check_output(['objdump', '-Cd', '--no-show-raw-insn', str(binary)], text=True)
    functions = re.split(r'(?=^[0-9a-f]+ <[^\n]+>:$)', assembly, flags=re.MULTILINE)
    selected_functions = [body for body in functions if any(name in body for name in ['vize_patina::markup::batch::MarkupRules::new', 'davinci_markup::davinci_markup', 'davinci_markup::davinci_l2_markup'])]
    assert selected_functions, 'no constructor/caller disassembly found'
    (out / (role + '-constructor-and-callers.asm')).write_text('\n'.join(selected_functions))
    receipt['roles'][role]['bench'] = {'argv': argv, 'sha256': hashlib.sha256(binary.read_bytes()).hexdigest(), 'profile': artifact['profile'], 'features': artifact['features']}
    (out / 'receipt.json').write_text(json.dumps(receipt, indent=2))
