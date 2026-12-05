#!/usr/bin/env python3
# Hosted diagnostic interceptor only; never changes inferior arguments or environment.
from pathlib import Path
import hashlib, json, os, resource, shutil, subprocess, sys
cases = {
    'dom': ('integration-', 'l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack'),
    'lsp': ('vize_maestro-', 'server::handlers::tests::css::jsx_style_elements_keep_completion_and_hover_opt_in_precedence'),
}
case = sys.argv[1]
if case not in cases:
    raise SystemExit('Refusing unregistered coverage stack case')
root = Path(__file__).resolve().parent / ('retained-' + case + '-first-signal')
root.mkdir(parents=True, exist_ok=False)
program = Path(sys.argv[2]).resolve()
arguments = sys.argv[3:]
expected = ['--exact', cases[case][1], '--nocapture']
if not program.name.startswith(cases[case][0]):
    raise SystemExit('Refusing a different test target')
workspace = Path(os.environ['GITHUB_WORKSPACE']).resolve()
if not program.is_relative_to(workspace / 'target' / 'llvm-cov-target'):
    raise SystemExit('Refusing a non-coverage test image')
source_sha = subprocess.check_output(['git', '-C', str(workspace), 'rev-parse', 'HEAD'], text=True).strip()
if source_sha != '11dcbf5459333a16ed1ea7e113f9755e49d9416c':
    raise SystemExit('Refusing a different original source')
subprocess.run(['git', '-C', str(workspace), 'diff', '--quiet', 'HEAD'], check=True)
if arguments != expected:
    raise SystemExit('Refusing arguments different from pinned nextest 0.9.146 ordinary test arguments')
sha = hashlib.sha256()
with program.open('rb') as source:
    for chunk in iter(lambda: source.read(1024 * 1024), b''):
        sha.update(chunk)
identity = {'case': case, 'source': source_sha, 'path': str(program), 'sha256': sha.hexdigest(), 'size': program.stat().st_size, 'argv': [str(program), *arguments], 'cwd': os.getcwd(), 'stack_limits': resource.getrlimit(resource.RLIMIT_STACK)}
(root / 'test-image.json').write_text(json.dumps(identity, indent=2) + '\n')
shutil.copyfile(program, root / 'original-instrumented-test.elf')
retained_sha = hashlib.sha256()
with (root / 'original-instrumented-test.elf').open('rb') as retained:
    for chunk in iter(lambda: retained.read(1024 * 1024), b''):
        retained_sha.update(chunk)
if retained_sha.hexdigest() != identity['sha256']:
    raise SystemExit('ELF retention mismatch')
# /proc retains the original exec environment even if Python coerced its own locale.
original_environment = dict(entry.split(b'=', 1) for entry in Path('/proc/self/environ').read_bytes().split(b'\0') if b'=' in entry)
env_hashes = {os.fsdecode(key): hashlib.sha256(value).hexdigest() for key, value in original_environment.items()}
(root / 'original-process-limits.txt').write_bytes(Path('/proc/self/limits').read_bytes())
(root / 'environment-value-hashes.json').write_text(json.dumps(env_hashes, indent=2) + '\n')
controls = ['RUSTFLAGS', 'RUSTDOCFLAGS', 'RUST_MIN_STACK', 'RUST_TEST_THREADS', 'NEXTEST_PROFILE', 'NEXTEST_EXECUTION_MODE', 'NEXTEST_TEST_PHASE', 'LLVM_PROFILE_FILE', 'CORSA_PATH', 'CORSA_EXECUTABLE', 'TSGO_PATH', 'TSGO_EXECUTABLE', 'TSRS_PATH', 'TSRS_EXECUTABLE']
(root / 'original-environment-controls.json').write_text(json.dumps({key: os.fsdecode(original_environment[key.encode()]) if key.encode() in original_environment else None for key in controls}, indent=2) + '\n')
text = (Path(__file__).resolve().parent / 'first-original-signal.gdb').read_text()
text = text.replace('@EXPECTED_ENV_PATH@', repr(str(root / 'environment-value-hashes.json')))
text = text.replace('@ENV_COMPARISON_PATH@', repr(str(root / 'inferior-environment-comparison.json')))
text = text.replace('@EXPECTED_LIMITS_PATH@', repr(str(root / 'original-process-limits.txt')))
script = root / 'actual-first-original-signal.gdb'
script.write_text(text)
tool_root = Path(__file__).resolve().parent / 'gdb-prerequisite'
prefix = tool_root / 'private-tool-prefix'
authority = json.loads((tool_root / 'private-gdb-command.json').read_text())
assert authority['prefix'] == str(prefix)
expected_debugger = [str(prefix / 'usr/lib/x86_64-linux-gnu/ld-linux-x86-64.so.2'), '--library-path', ':'.join(str(prefix / part) for part in ['usr/lib/x86_64-linux-gnu', 'lib/x86_64-linux-gnu', 'usr/lib', 'lib']), str(prefix / 'usr/bin/gdb'), '--data-directory=' + str(prefix / 'usr/share/gdb')]
assert authority['argv'] == expected_debugger
expected_files = {row['relative'] for row in authority['files']}
actual_files = {str(path.relative_to(prefix)) for path in prefix.rglob('*') if path.is_file() or path.is_symlink()}
assert actual_files == expected_files
external = authority['readonly_host_dependencies']
expected_external = {
    'usr/lib/python3.12/sitecustomize.py': ('libpython3.12-minimal', '3.12.3-1ubuntu0.18', 'd79b8b27a0c92f47658ee72dd5c120063dba237c7d2e54c3748496ec867b17db', '/etc/python3.12/sitecustomize.py'),
    'usr/share/zoneinfo/localtime': ('tzdata', '2026f-0ubuntu0.24.04.1', '9e6592d18ebbe2ac04f931089bb1d01836fc9702eb2514e3ad4a65eac5b50ca3', '/etc/localtime'),
}
assert set(external) == set(expected_external)
for relative, expected in expected_external.items():
    record = external[relative]
    assert (record['signed_owner'], record['owner_version'], record['owner_deb_sha256'], record['target']) == expected
    target = Path(record['target']).resolve(strict=True)
    assert str(target) == record['resolved'] and target.is_file()
    assert target.stat().st_size == record['bytes'] and hashlib.sha256(target.read_bytes()).hexdigest() == record['sha256']
for row in authority['files']:
    file = prefix / row['relative']
    assert row['relative'] in external or file.resolve().is_relative_to(prefix)
    if row['kind'] == 'symlink':
        assert file.is_symlink() and os.readlink(file) == row['target']
    else:
        assert not file.is_symlink() and file.is_file() and file.stat().st_size == row['bytes']
        digest = hashlib.sha256()
        with file.open('rb') as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b''):
                digest.update(chunk)
        assert digest.hexdigest() == row['sha256']
(root / 'private-debugger-authority.json').write_text(json.dumps(authority, indent=2) + '\n')
command = [*expected_debugger, '--batch', '--nx', '--return-child-result', '-x', str(script), '--args', str(program), *arguments]
(root / 'debugger-argv.json').write_text(json.dumps(command, indent=2) + '\n')
with (root / 'gdb-first-invocation.raw.log').open('wb') as log:
    result = subprocess.run(command, env=original_environment, stdout=log, stderr=subprocess.STDOUT)
comparison_path = root / 'inferior-environment-comparison.json'
comparison = json.loads(comparison_path.read_text()) if comparison_path.exists() else None
captured = b'FIRST_ORIGINAL_INFERIOR_FAULT' in (root / 'gdb-first-invocation.raw.log').read_bytes()
authority = comparison is not None and comparison.get('identical_environment') is True and comparison.get('identical_stack_limits') is True
terminal = {'returncode': result.returncode, 'first_fault_captured': captured, 'authority_checks_passed': authority, 'original_argv_preserved': True, 'initial_exec_environment_preserved': True, 'comparison': comparison}
(root / 'debugger-terminal.json').write_text(json.dumps(terminal, indent=2) + '\n')
status = result.returncode if result.returncode >= 0 else 128 - result.returncode
if not captured or not authority:
    print('Unresolved diagnostic: no original first fault or failed environment/stack authority', file=sys.stderr)
    status = status or 65
sys.exit(status)
