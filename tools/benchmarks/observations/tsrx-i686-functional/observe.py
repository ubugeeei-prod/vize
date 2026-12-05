"""Supplementary actual-i686 cfg/build/full-output evidence. No performance qualification."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

from capacity_sources import HEAD_HASHES as CAPACITY_FILES, capacity_sources, self_test as capacity_self_test

from checks import (EXAMPLE, GENERATED, MAPPED_TEST, TARGET, actual_compiler, actual_executable,
                    actual_libtest_executable, build_environment, elf32, final_custody,
                    fresh_target, mapped32_receipts, ordinary_text_source, packet, self_test, unique_json)

BASE = '70d043ca33307ce285157ed39a3f9ddc9bd62e4f'
BASE_TREE = '758a0cbd41dbd82a67a58f3e24507a928c757430'
HEAD = '004e50274f8016a6df43b0213067386d597e932c'
HEAD_TREE = 'dd4c9bddad90ccf866d80304bea763666a894602'
OBSERVER_HASH = 'a69885081228b94183bcce4213a9f4837038637779d0f9b3a5184cac5b80e6ba'
ALLOCATOR_HASH = 'f5b126d4dc54a930e7b0c1877934887b2df5cab6cdb9f625bef9e4d22ba25e59'
INPUT_HASH = '2a324c180b777e07aefd3426bf1ea709b163534c2beda3df3e3b52e59be815c8'
PREFIX = 'tools/benchmarks/observations/tsrx-i686-functional/'
WORKFLOW = '.github/workflows/tsrx-i686-functional.yml'
OWN = [PREFIX + name for name in ['observe.py', 'checks.py', 'observer.rs', 'allocations.rs', 'fixtures.json']] + [WORKFLOW] + [PREFIX + 'capacity_sources.py']
SNAPSHOT = ['Cargo.toml', 'Cargo.lock', '.cargo/config.toml', 'rust-toolchain.toml',
    'davinci/vize_l0/Cargo.toml', 'davinci/vize_l0/src/lib.rs',
    'davinci/vize_l0/src/string_builder/text_buf.rs', 'davinci/vize_l4/Cargo.toml',
    'davinci/vize_l4/src/write.rs', 'davinci/vize_l4/src/write/tests.rs',
    'davinci/vize_l4/src/lang/tsrx.rs', 'davinci/vize_l4/src/lang/tsrx/dom.rs',
    'davinci/vize_l4/src/lang/tsrx/erase.rs', 'davinci/vize_l4/src/targets/dom/artifact/run.rs',
    'davinci/vize_l4/src/targets/dom/artifact/buf/recorded.rs',
    'tools/benchmarks/scripts/content-mapper-normalize-alloc.rs.txt',
    'davinci/vize_l4/src/targets/dom/artifact/buf.rs',
    'davinci/vize_l4/src/targets/dom/artifact/buf/links.rs',
    'davinci/vize_l4/src/targets/dom/artifact/links/static_tree.rs',
    "davinci/vize_l4/src/targets/dom/artifact/buf/recorded_spans.rs",
    'davinci/vize_l4/src/targets/dom.rs',
    'davinci/vize_l4/src/targets/dom/artifact/buf/preamble.rs',
    'crates/vize_atelier_core/src/codegen/source_map.rs',
    'crates/vize_atelier_sfc/src/module_map.rs',
]
HEAD_SNAPSHOT = ['davinci/vize_l4/src/write/document/partial.rs',
    'davinci/vize_l4/src/targets/dom/render_capacity.rs',
    'davinci/vize_l4/src/targets/dom/artifact/buf/preamble/capacity.rs']


def sha(data):
    return hashlib.sha256(data).hexdigest()


def binding():
    assert isinstance(HEAD, str) and re.fullmatch('[0-9a-f]{40}', HEAD), 'approved product HEAD is not bound'
    assert isinstance(HEAD_TREE, str) and re.fullmatch('[0-9a-f]{40}', HEAD_TREE), 'approved product tree is not bound'
    assert HEAD != BASE
    return HEAD, HEAD_TREE


def main():
    base, head, out = [Path(arg).resolve() for arg in sys.argv[1:4]]
    out.mkdir(exist_ok=False); raw = out / 'raw'; raw.mkdir()
    driver = Path(__file__).resolve().parent
    driver_sha = os.environ.get('GITHUB_WORKFLOW_SHA')
    roots, commits, trees = {'base': base, 'head': head}, {'base': BASE, 'head': HEAD}, {'base': BASE_TREE, 'head': HEAD_TREE}
    own, staged = {}, []
    env_common = {**os.environ, 'CARGO_INCREMENTAL': '0', 'CARGO_TERM_COLOR': 'never', 'RAYON_NUM_THREADS': '1'}
    manifest = {'schema': 1, 'base': BASE, 'head': HEAD, 'trees': trees, 'driver': driver_sha,
        'target': TARGET, 'profile': 'ci-opt', 'features': ['typescript'], 'driverSources': own,
        'observerSha256': OBSERVER_HASH, 'allocatorSha256': ALLOCATOR_HASH,
        'scope': 'actual i686 compilation/cfg, unchanged original30 raw+erased full code packets and production Mapped32 capacity/pointer/scalar-link functional control; no latency, Ir, heap-cost, RSS, stack-cost or shipping-size qualification',
        'observer': 'unchanged a698 NoMap observer; verify mode only, source_map=false and rejects any returned map; failures retain diagnostics in stderr',
        'allocator': 'ordinary default allocator; pinned f5 helper staged byte-for-byte but tsrx_observe_alloc is absent and helper is not compiled',
        'sources': [], 'fixtures': [], 'stagedObservers': staged, 'metadataTargets': {}, 'targets': {},
        'metadataTargetReceipts': {}, 'targetReceipts': {}, 'cargoPackages': {}, 'cargoArtifacts': {},
        'compilerCommands': {}, 'binaries': {}, 'binaryPaths': {}, 'runtimeCwd': str(base),
        'beforeExecutionCustodyAttempted': False, 'beforeExecutionCustodyFailures': None,
        'beforeExecutionCustodyChecksPassed': None, 'headOnlyTest': MAPPED_TEST}
    report = {'manifest': manifest, 'packets': {}, 'comparisons': [], 'mapped32': None, 'failures': []}

    def save():
        manifest['rawFileSet'] = sorted(str(p.relative_to(out)) for p in raw.iterdir() if p.is_file())
        manifest['snapshotFileSet'] = sorted('sources/' + entry['side'] + '/' + entry['path']
                                             for entry in manifest['sources'] + manifest['fixtures'])
        for name, value in [('manifest.json', manifest), ('report.json', report)]:
            (out / name).write_text(json.dumps(value, indent=2, ensure_ascii=False) + '\n')

    def command(label, args, cwd=None, env=None, timeout=240):
        assert not (raw / (label + '.status.json')).exists(), 'duplicate command label: ' + label
        args = [str(arg) for arg in args]
        try:
            result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, timeout=timeout)
        except subprocess.TimeoutExpired as error:
            (raw / (label + '.stdout')).write_bytes(error.stdout or b'')
            (raw / (label + '.stderr')).write_bytes(error.stderr or b'')
            (raw / (label + '.status.json')).write_text(json.dumps({'argv': args, 'cwd': str(cwd), 'timeout': timeout}))
            raise
        (raw / (label + '.stdout')).write_bytes(result.stdout)
        (raw / (label + '.stderr')).write_bytes(result.stderr)
        (raw / (label + '.status.json')).write_text(json.dumps({'argv': args, 'cwd': str(cwd), 'returncode': result.returncode}))
        assert result.returncode == 0, label + ': ' + result.stderr.decode(errors='replace')
        return result.stdout

    def git(label, root, *args):
        return command(label, ['git', '-C', root, *args])

    def custody(phase):
        errors = []
        def check(label, operation):
            try:
                assert operation(), label
            except BaseException as error:
                errors.append({'check': label, 'type': type(error).__name__, 'message': str(error)})
        check('driver-head', lambda: git('driver-' + phase, driver, 'rev-parse', 'HEAD').decode().strip() == driver_sha)
        for side, root in roots.items():
            check(side + '-head', lambda side=side, root=root: git(side + '-' + phase + '-head', root, 'rev-parse', 'HEAD').decode().strip() == commits[side])
            check(side + '-tree', lambda side=side, root=root: git(side + '-' + phase + '-tree', root, 'rev-parse', 'HEAD^{tree}').decode().strip() == trees[side])
            check(side + '-clean', lambda side=side, root=root: not git(side + '-' + phase + '-clean', root, 'status', '--porcelain', '--untracked-files=no').strip())
            expected = [GENERATED + '/allocations.rs', GENERATED + '/main.rs'] if side in staged else []
            check(side + '-untracked', lambda side=side, root=root, expected=expected: git(side + '-' + phase + '-untracked', root, 'ls-files', '--others', '--exclude-standard').decode().splitlines() == expected)
            for entry in manifest['sources'] + manifest['fixtures']:
                if entry['side'] == side:
                    check(side + '-source-' + entry['path'], lambda entry=entry, root=root: sha((root / entry['path']).read_bytes()) == entry['sha256'])
                    check(side + '-snapshot-' + entry['path'], lambda entry=entry: sha((out / 'sources' / entry['side'] / entry['path']).read_bytes()) == entry['sha256'])
            if side in staged:
                for filename, digest in [('main.rs', OBSERVER_HASH), ('allocations.rs', ALLOCATOR_HASH)]:
                    check(side + '-' + filename, lambda root=root, filename=filename, digest=digest: sha((root / GENERATED / filename).read_bytes()) == digest)
        for filename in HEAD_SNAPSHOT:
            check('base-absent-source-' + filename, lambda filename=filename:
                  not (base / filename).exists() and not (base / filename).is_symlink())
        for filename, digest in own.items():
            path = driver / Path(filename).name if filename != WORKFLOW else driver.parents[3] / WORKFLOW
            check(filename, lambda path=path, digest=digest: sha(path.read_bytes()) == digest)
        if 'inputSha256' in manifest:
            check('inputs', lambda: sha((out / 'inputs.json').read_bytes()) == manifest['inputSha256'])
        for side, digest in manifest['binaries'].items():
            check(side + '-binary', lambda side=side, digest=digest: sha((out / (side + '-i686')).read_bytes()) == digest)
        return errors

    def snapshot(side, filename, category):
        blob = git(side + '-blob-' + str(len(manifest['sources']) + len(manifest['fixtures'])), roots[side], 'show', commits[side] + ':' + filename)
        assert (roots[side] / filename).read_bytes() == blob
        target = out / 'sources' / side / filename; target.parent.mkdir(parents=True, exist_ok=True); target.write_bytes(blob)
        manifest[category].append({'side': side, 'path': filename, 'bytes': len(blob), 'sha256': sha(blob)})
        return blob

    def work():
        binding(); build_environment(os.environ)
        assert re.fullmatch('[0-9a-f]{40}', driver_sha or '')
        assert git('driver-head', driver, 'rev-parse', 'HEAD').decode().strip() == driver_sha
        for filename in OWN:
            blob = git('driver-' + Path(filename).name, driver, 'show', driver_sha + ':' + filename)
            path = driver / Path(filename).name if filename != WORKFLOW else driver.parents[3] / WORKFLOW
            assert path.read_bytes() == blob
            own[filename] = sha(blob)
        assert sha((driver / 'observer.rs').read_bytes()) == OBSERVER_HASH
        assert sha((driver / 'allocations.rs').read_bytes()) == ALLOCATOR_HASH
        tools = [('rustc', ['rustc', '-Vv']), ('cargo', ['cargo', '-Vv']),
            ('installed-targets', ['rustup', 'target', 'list', '--installed']),
            ('target-cfg', ['rustc', '--print', 'cfg', '--target', TARGET]), ('uname', ['uname', '-a']),
            ('clang', ['clang', '--version']), ('gcc', ['gcc', '--version']),
            ('packages', ['dpkg-query', '-W', 'gcc-multilib', 'libc6-dev-i386', 'clang', 'binutils'])]
        manifest['tools'] = {name: command(name, args).decode() for name, args in tools}
        assert re.search(r'^release: 1\.100\.0$', manifest['tools']['rustc'], re.M)
        assert re.search(r'^commit-hash: 0ef1bc386059596dada8fb65b50425aab2ea637a$', manifest['tools']['rustc'], re.M)
        assert re.search(r'^host: x86_64-unknown-linux-gnu$', manifest['tools']['rustc'], re.M)
        assert re.search(r'^release: 1\.100\.0$', manifest['tools']['cargo'], re.M)
        assert TARGET in manifest['tools']['installed-targets'].splitlines()
        cfg = manifest['tools']['target-cfg'].splitlines()
        assert 'target_pointer_width="32"' in cfg and 'target_arch="x86"' in cfg and 'target_endian="little"' in cfg
        for side, root in roots.items():
            assert git(side + '-head', root, 'rev-parse', 'HEAD').decode().strip() == commits[side]
            assert git(side + '-tree', root, 'rev-parse', 'HEAD^{tree}').decode().strip() == trees[side]
            assert not git(side + '-clean', root, 'status', '--porcelain').strip()
            for filename in SNAPSHOT + (HEAD_SNAPSHOT if side == 'head' else []):
                snapshot(side, filename, 'sources')
        absent = git('base-partial-absent', base, 'ls-tree', '--name-only', BASE, '--', HEAD_SNAPSHOT[0])
        assert not absent.strip(), 'unexpected baseline requested-Mapped source'
        for index, filename in enumerate(HEAD_SNAPSHOT[1:]):
            absent = git('base-capacity-absent-' + str(index), base, 'ls-tree', '--name-only', BASE, '--', filename)
            assert not absent.strip(), 'unexpected baseline capacity helper source'
            assert not (base / filename).exists() and not (base / filename).is_symlink()
        manifest['baseAbsentSources'] = HEAD_SNAPSHOT
        git('ancestry', head, 'merge-base', '--is-ancestor', BASE, HEAD)
        for name in ['Cargo.toml', 'Cargo.lock', '.cargo/config.toml', 'rust-toolchain.toml', 'davinci/vize_l0/Cargo.toml', 'davinci/vize_l4/Cargo.toml']:
            assert (base / name).read_bytes() == (head / name).read_bytes(), 'changed build recipe: ' + name
        writer_path = 'davinci/vize_l4/src/write.rs'
        dom_path = 'davinci/vize_l4/src/lang/tsrx/dom.rs'
        selected_dom, capacity_witness = capacity_sources(
            {filename: (head / filename).read_bytes() for filename in CAPACITY_FILES}, HEAD, HEAD_TREE)
        manifest['head64OnlyCapacitySourceWitness'] = capacity_witness
        original_text = ordinary_text_source(
            (base / writer_path).read_bytes(), (head / writer_path).read_bytes(),
            (base / dom_path).read_bytes(), selected_dom)
        assert original_text['writerSha256'] == 'ad36f4d9c8a3e0b529910fbf840d196db55111b976ee741fa1d14abdc19bfaa7'
        assert original_text['domPrefixSha256'] == 'c286fe154e29029b01816c294a3de7b35efa7fe5172bfcd32785a726fd5f8f47'
        manifest['head32BitSourceWitness'] = {
            'kind': 'original-70d-compact-writer-and-ordinary-dom', 'reference': BASE,
            'writerPath': writer_path, 'domPath': dom_path, **original_text,
            'domInput': 'only exact pinned cfg64 capacity text excluded; raw sources/helpers fully hash-bound'}
        fixtures = unique_json((driver / 'fixtures.json').read_bytes()); assert len(fixtures) == 30
        inputs = []
        for name, size, digest in fixtures:
            filename = 'tests/_fixtures/tsrx/' + name
            before, after = [snapshot(side, filename, 'fixtures') for side in roots]
            assert before == after and len(after) == size and sha(after) == digest
            inputs.append([name, after.decode()])
        assert len({row[0] for row in inputs}) == 30
        input_bytes = json.dumps(inputs, ensure_ascii=False, separators=(',', ':')).encode()
        assert sha(input_bytes) == INPUT_HASH
        (out / 'inputs.json').write_bytes(input_bytes); manifest['inputSha256'] = INPUT_HASH
        metadata_by_side = {}
        for side, root in roots.items():
            directory = root / GENERATED; assert not directory.exists(); directory.mkdir(parents=True)
            for source, destination in [('observer.rs', 'main.rs'), ('allocations.rs', 'allocations.rs')]:
                (directory / destination).write_bytes((driver / source).read_bytes())
            staged.append(side)
            metadata_target = out / ('metadata-' + side)
            manifest['metadataTargetReceipts'][side] = fresh_target(metadata_target)
            manifest['metadataTargets'][side] = str(metadata_target)
            meta_env = {**env_common, 'CARGO_TARGET_DIR': str(metadata_target)}; build_environment(meta_env, metadata_target)
            metadata = unique_json(command(side + '-metadata', ['cargo', 'metadata', '--locked', '--no-deps', '--format-version', '1'], root, meta_env))
            metadata_by_side[side] = metadata
            target = out / ('target-' + side); manifest['targetReceipts'][side] = fresh_target(target)
            manifest['targets'][side] = str(target)
            build_env = {**env_common, 'CARGO_TARGET_DIR': str(target)}; build_environment(build_env, target)
            assert not list(target.iterdir()); manifest['targetReceipts'][side]['emptyBeforeFirstBuild'] = True
            args = ['cargo', 'rustc', '--message-format=json-render-diagnostics', '--verbose', '--locked', '--target', TARGET,
                '--profile', 'ci-opt', '-p', 'vize_l4', '--features', 'typescript', '--example', EXAMPLE, '--', '--check-cfg=cfg(tsrx_observe_alloc)']
            save(); output = command(side + '-build', args, root, build_env, 1800)
            executable, package, artifact = actual_executable(output.decode(), metadata, root, target, metadata_target)
            manifest['cargoPackages'][side], manifest['cargoArtifacts'][side] = package, artifact
            (raw / (side + '-artifact.json')).write_text(json.dumps(artifact, indent=2) + '\n')
            manifest['compilerCommands'][side] = actual_compiler((raw / (side + '-build.stderr')).read_text())
            binary = out / (side + '-i686'); shutil.copyfile(executable, binary); binary.chmod(0o755)
            elf32(binary.read_bytes()); manifest['binaries'][side] = sha(binary.read_bytes()); manifest['binaryPaths'][side] = str(binary)
            header = command(side + '-readelf-header', ['readelf', '-W', '-h', binary]).decode()
            program = command(side + '-readelf-program', ['readelf', '-W', '-l', binary]).decode()
            assert re.search(r'Class:\s+ELF32', header) and re.search(r'Machine:\s+Intel 80386', header)
            assert 'Requesting program interpreter: /lib/ld-linux.so.2' in program
            manifest.setdefault('elfWitness', {})[side] = {'class': 'ELF32', 'machine': 'Intel 80386', 'interpreter': '/lib/ld-linux.so.2'}
        # The production Mapped control uses a third empty build target. Only
        # the immutable head package descriptor is reused, never either build.
        test_target = out / 'target-head-libtest'
        manifest['targetReceipts']['head-libtest'] = fresh_target(test_target)
        manifest['targets']['head-libtest'] = str(test_target)
        test_env = {**env_common, 'CARGO_TARGET_DIR': str(test_target)}; build_environment(test_env, test_target)
        assert not list(test_target.iterdir()); manifest['targetReceipts']['head-libtest']['emptyBeforeFirstBuild'] = True
        args = ['cargo', 'test', '--message-format=json-render-diagnostics', '--verbose', '--locked', '--target', TARGET,
                '--profile', 'ci-opt', '-p', 'vize_l4', '--features', 'typescript', '--lib', '--no-run']
        save(); output = command('head-libtest-build', args, head, test_env, 1800)
        executable, package, artifact = actual_libtest_executable(output.decode(), metadata_by_side['head'], head, test_target, Path(manifest['metadataTargets']['head']))
        assert package == manifest['cargoPackages']['head']
        manifest['libtestMetadataSource'] = 'head-metadata only; third build target was empty'
        manifest['cargoArtifacts']['head-libtest'] = artifact
        (raw / 'head-libtest-artifact.json').write_text(json.dumps(artifact, indent=2) + '\n')
        manifest['compilerCommands']['head-libtest'] = actual_compiler((raw / 'head-libtest-build.stderr').read_text(), library_test=True)
        binary = out / 'head-libtest-i686'; shutil.copyfile(executable, binary); binary.chmod(0o755)
        elf32(binary.read_bytes()); manifest['binaries']['head-libtest'] = sha(binary.read_bytes()); manifest['binaryPaths']['head-libtest'] = str(binary)
        header = command('head-libtest-readelf-header', ['readelf', '-W', '-h', binary]).decode()
        program = command('head-libtest-readelf-program', ['readelf', '-W', '-l', binary]).decode()
        assert re.search(r'Class:\s+ELF32', header) and re.search(r'Machine:\s+Intel 80386', header)
        assert 'Requesting program interpreter: /lib/ld-linux.so.2' in program
        manifest['elfWitness']['head-libtest'] = {'class': 'ELF32', 'machine': 'Intel 80386', 'interpreter': '/lib/ld-linux.so.2'}
        manifest['beforeExecutionCustodyAttempted'] = True
        manifest['beforeExecutionCustodyFailures'] = custody('before-execution')
        manifest['beforeExecutionCustodyChecksPassed'] = not manifest['beforeExecutionCustodyFailures']
        assert manifest['beforeExecutionCustodyChecksPassed'], 'custody failed before functional execution'
        save()
        for erase in [False, True]:
            key = 'erased' if erase else 'raw'
            report['packets'][key] = {}
            for side in roots:
                output = command(side + '-verify-' + key, [out / (side + '-i686'), 'verify', out / 'inputs.json', str(erase).lower()], base, env_common)
                report['packets'][key][side] = packet(output, [row[0] for row in inputs])
            for before, after in zip(report['packets'][key]['base'], report['packets'][key]['head']):
                row = {'name': before[0], 'eraseTypes': erase, 'equal': before == after}
                report['comparisons'].append(row)
                if not row['equal']:
                    report['failures'].append({'kind': 'full-code-packet', **row})
        assert len(report['comparisons']) == 60
        output = command('head-mapped32-test', [out / 'head-libtest-i686', MAPPED_TEST, '--exact', '--nocapture', '--test-threads=1'], base, env_common)
        report['mapped32'] = mapped32_receipts(output.decode(), (raw / 'head-mapped32-test.stderr').read_text())
    final_custody(work, lambda: custody('final'), manifest, report, save)
    assert not report['failures'], 'unqualified functional rows retained'
    print(json.dumps({'workloads': 30, 'rawPlusErasedComparisons': 60, 'qualified': manifest['qualified'], 'scope': manifest['scope']}))


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('optimized Python would disable custody assertions')
    if sys.argv[1:] == ['--self-test']:
        self_test()
        capacity_self_test()
    elif sys.argv[1:] == ['--binding']:
        head, tree = binding()
        print('head=' + head + '\ntree=' + tree)
    else:
        main()
