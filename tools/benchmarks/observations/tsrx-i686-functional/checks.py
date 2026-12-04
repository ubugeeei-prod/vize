"""Custody and actual i686 artifact guards; no performance estimator."""
import json
from pathlib import Path
import re
import shlex
import struct
import traceback

TARGET = 'i686-unknown-linux-gnu'
EXAMPLE = 'tsrx_no_map_observer'
GENERATED = 'davinci/vize_l4/examples/' + EXAMPLE
PROFILE = {'opt_level': '3', 'debuginfo': 0, 'debug_assertions': False,
           'overflow_checks': False, 'test': False}


def unique_json(text):
    def pairs(entries):
        result = {}
        for key, value in entries:
            assert key not in result, 'duplicate JSON key: ' + key
            result[key] = value
        return result
    return json.loads(text, object_pairs_hook=pairs,
        parse_constant=lambda value: (_ for _ in ()).throw(AssertionError('nonfinite JSON')))


def build_environment(environment, target=None):
    linker = 'CARGO_TARGET_I686_UNKNOWN_LINUX_GNU_LINKER'
    blocked = {'RUSTFLAGS', 'CARGO_ENCODED_RUSTFLAGS', 'RUSTDOCFLAGS', 'CARGO_ENCODED_RUSTDOCFLAGS',
               'RUSTC', 'RUSTDOC', 'RUSTC_WRAPPER', 'RUSTC_WORKSPACE_WRAPPER', 'RUSTC_BOOTSTRAP', 'RUSTC_LOG'}
    for key, value in environment.items():
        if not value:
            continue
        assert key not in blocked and not key.startswith('CARGO_PROFILE_'), key
        assert not key.startswith('CARGO_BUILD_') or key == 'CARGO_BUILD_JOBS', key
        if key.startswith('CARGO_TARGET_'):
            assert key in {linker, 'CARGO_TARGET_DIR'}, key
            if key == 'CARGO_TARGET_DIR':
                assert target is not None and value == str(target), key
    assert environment.get(linker) == 'clang'
    assert environment.get('CARGO_INCREMENTAL') == '0'
    assert environment.get('CARGO_BUILD_JOBS') == '4'
    assert environment.get('RUSTUP_TOOLCHAIN') == '1.100.0'


def fresh_target(path):
    assert not path.exists() and not path.is_symlink(), 'target existed before this source build'
    path.mkdir()
    assert not list(path.iterdir())
    return {'path': str(path.resolve()), 'existedBefore': False, 'emptyBeforeFirstCargo': True}


def actual_executable(output, metadata, root, target, metadata_target):
    root, target = root.resolve(strict=True), target.resolve(strict=True)
    assert Path(metadata['workspace_root']).resolve() == root
    assert Path(metadata['target_directory']).resolve() == metadata_target.resolve(strict=True)
    packages = [p for p in metadata['packages'] if p['name'] == 'vize_l4']
    assert len(packages) == 1
    package = packages[0]
    assert package['source'] is None and metadata['workspace_members'].count(package['id']) == 1
    assert Path(package['manifest_path']).resolve() == root / 'davinci/vize_l4/Cargo.toml'
    targets = [t for t in package['targets'] if t['name'] == EXAMPLE]
    assert len(targets) == 1
    example = targets[0]
    assert example['kind'] == ['example'] and example['crate_types'] == ['bin'] and example['edition'] == '2024'
    assert Path(example['src_path']).resolve() == root / GENERATED / 'main.rs'
    records = [unique_json(line) for line in output.splitlines() if line.strip()]
    finished = [r for r in records if r.get('reason') == 'build-finished']
    assert len(finished) == 1 and finished[0]['success'] is True
    artifacts = [r for r in records if r.get('reason') == 'compiler-artifact'
                 and r.get('target', {}).get('name') == EXAMPLE]
    assert len(artifacts) == 1, 'missing or duplicate actual executable artifact'
    artifact = artifacts[0]
    assert artifact['package_id'] == package['id'] and artifact['manifest_path'] == package['manifest_path']
    assert artifact['target'] == example and artifact['features'] == ['typescript']
    assert artifact['profile'] == PROFILE and artifact['fresh'] is False
    executable = Path(artifact['executable']).resolve(strict=True)
    assert executable.is_file() and executable.is_relative_to(target)
    assert executable == target / TARGET / 'ci-opt/examples' / EXAMPLE
    assert artifact['filenames'] == [artifact['executable']]
    return executable, package, artifact


def actual_compiler(stderr):
    text = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', stderr)
    lines = [line for line in text.splitlines() if 'Running ' in line and '--crate-name ' + EXAMPLE in line]
    assert len(lines) == 1
    command = lines[0].split('Running ', 1)[1]
    assert command.startswith('`') and command.endswith('`')
    args = shlex.split(command[1:-1])
    assert Path(args[0]).name == 'rustc' and args[args.index('--crate-name') + 1] == EXAMPLE
    assert '--edition=2024' in args
    codegen, cfg, targets = {}, [], []
    iterator = iter(args[1:])
    for arg in iterator:
        if arg == '-C' or arg.startswith('-C'):
            key, value = (next(iterator) if arg == '-C' else arg[2:]).split('=', 1)
            assert key not in codegen
            codegen[key] = value
        elif arg == '--cfg' or arg.startswith('--cfg='):
            cfg.append(next(iterator) if arg == '--cfg' else arg.split('=', 1)[1])
        elif arg == '--target' or arg.startswith('--target='):
            targets.append(next(iterator) if arg == '--target' else arg.split('=', 1)[1])
    assert targets == [TARGET] and cfg == ['feature="typescript"']
    for key, value in {'opt-level': '3', 'lto': 'thin', 'codegen-units': '16', 'linker': 'clang'}.items():
        assert codegen[key] == value, key
    return lines[0]


def elf32(data):
    assert len(data) >= 52 and data[:6] == b'\x7fELF\x01\x01', 'not an ELF32 little-endian executable'
    kind, machine = struct.unpack_from('<HH', data, 16)
    assert kind in {2, 3} and machine == 3, 'not an Intel80386 executable'
    assert struct.unpack_from('<I', data, 24)[0] > 0, 'missing executable entry point'


def packet(text, names):
    rows = unique_json(text)
    assert len(rows) == len(names) == 30
    assert all(isinstance(row, list) and len(row) == 2 and row[0] == name
               and isinstance(row[1], str) and row[1] for row, name in zip(rows, names))
    return rows


def final_custody(work, after, manifest, report, save):
    original = None
    manifest.update(campaignComplete=False, finalCustodyAttempted=False, finalCustodyVerified=False,
                    primaryFailure=None, custodyFailures=[], qualified=False, afterStatus='incomplete')
    try:
        work()
        manifest['campaignComplete'] = True
    except BaseException as error:
        original = error
        manifest['primaryFailure'] = {'type': type(error).__name__, 'message': str(error),
                                     'traceback': ''.join(traceback.format_exception(error))}
    finally:
        manifest['finalCustodyAttempted'] = True
        try:
            manifest['custodyFailures'] = after()
        except BaseException as error:
            manifest['custodyFailures'] = [{'check': 'final-custody', 'type': type(error).__name__, 'message': str(error)}]
        manifest['finalCustodyChecksPassed'] = not manifest['custodyFailures']
        manifest['finalCustodyVerified'] = manifest['campaignComplete'] and manifest['finalCustodyChecksPassed']
        manifest['qualified'] = manifest['finalCustodyVerified'] and not report['failures']
        manifest['afterStatus'] = ('incomplete' if not manifest['campaignComplete'] else
                                   'complete' if manifest['finalCustodyVerified'] else 'custody-failed')
        try:
            save()
        except BaseException as error:
            manifest['custodyFailures'].append({'check': 'save-final', 'type': type(error).__name__, 'message': str(error)})
            manifest.update(finalCustodyChecksPassed=False, finalCustodyVerified=False, qualified=False,
                            afterStatus='custody-failed' if manifest['campaignComplete'] else 'incomplete')
            if original is None:
                original = error
    if original is not None:
        raise original
    assert manifest['finalCustodyVerified'], 'final custody failed'


def self_test():
    import copy
    import tempfile
    count = 0
    def rejects(operation):
        nonlocal count
        try:
            operation()
        except (AssertionError, KeyError, ValueError, FileNotFoundError):
            count += 1
            return
        raise AssertionError('invalid functional/custody control admitted')
    env = {'CARGO_TARGET_I686_UNKNOWN_LINUX_GNU_LINKER': 'clang', 'CARGO_INCREMENTAL': '0',
           'CARGO_BUILD_JOBS': '4', 'RUSTUP_TOOLCHAIN': '1.100.0'}
    build_environment(env)
    for key in ['RUSTFLAGS', 'RUSTC_WRAPPER', 'CARGO_PROFILE_CI_OPT_OPT_LEVEL', 'CARGO_BUILD_TARGET', 'CARGO_TARGET_DIR']:
        rejects(lambda key=key: build_environment({**env, key: 'foreign'}))
    line = (' Running `/rustc --crate-name tsrx_no_map_observer --edition=2024 --target i686-unknown-linux-gnu '
            '-C opt-level=3 -C lto=thin -C codegen-units=16 -C linker=clang --cfg \'feature="typescript"\'`')
    actual_compiler(line)
    for altered in [line.replace('i686-', 'x86_64-'), line.replace('linker=clang', 'linker=gcc'),
                    line[:-1] + ' --cfg tsrx_observe_alloc`', line + '\n' + line]:
        rejects(lambda altered=altered: actual_compiler(altered))
    native = bytearray(52); native[:6] = b'\x7fELF\x01\x01'
    struct.pack_into('<HH', native, 16, 3, 3); struct.pack_into('<I', native, 24, 4096)
    elf32(native)
    for offset, value in [(4, 2), (5, 2), (18, 62), (25, 0)]:
        bad = bytearray(native);bad[offset] = value
        rejects(lambda bad=bad: elf32(bad))
    names = ['synthetic-' + str(n) for n in range(30)]
    good = [[name, 'entire code'] for name in names]
    packet(json.dumps(good), names)
    for rows in [good[:-1], good[::-1], [[names[0], '']] + good[1:]]:
        rejects(lambda rows=rows: packet(json.dumps(rows), names))
    with tempfile.TemporaryDirectory() as directory:
        root = Path(directory); target = root / 'target'; meta = root / 'metadata'
        fresh_target(target); fresh_target(meta); rejects(lambda: fresh_target(target))
        executable = target / TARGET / 'ci-opt/examples' / EXAMPLE
        executable.parent.mkdir(parents=True); executable.write_bytes(native)
        example = {'name': EXAMPLE, 'kind': ['example'], 'crate_types': ['bin'], 'edition': '2024',
                   'src_path': str(root / GENERATED / 'main.rs')}
        package = {'name': 'vize_l4', 'id': 'synthetic-local-package', 'source': None,
                   'manifest_path': str(root / 'davinci/vize_l4/Cargo.toml'), 'targets': [example]}
        metadata = {'workspace_root': str(root), 'target_directory': str(meta), 'packages': [package],
                    'workspace_members': [package['id']]}
        artifact = {'reason': 'compiler-artifact', 'package_id': package['id'], 'manifest_path': package['manifest_path'],
            'target': example, 'features': ['typescript'], 'profile': PROFILE, 'fresh': False,
            'executable': str(executable), 'filenames': [str(executable)]}
        def output(row):
            return json.dumps(row) + '\n' + json.dumps({'reason': 'build-finished', 'success': True})
        actual_executable(output(artifact), metadata, root, target, meta)
        for field, value in [('fresh', True), ('features', []), ('package_id', 'foreign'), ('executable', str(root / 'missing'))]:
            rejects(lambda field=field, value=value: actual_executable(output({**artifact, field: value}), metadata, root, target, meta))
        rejects(lambda: actual_executable(output(artifact) + '\n' + json.dumps(artifact), metadata, root, target, meta))
        wrong = copy.deepcopy(metadata);wrong['packages'][0]['source'] = 'foreign'
        rejects(lambda: actual_executable(output(artifact), wrong, root, target, meta))
    for mode in ['partial', 'custody', 'partial-and-custody', 'complete-negative']:
        m, r, saved = {}, {'failures': ['retained'] if mode == 'complete-negative' else []}, []
        def work():
            if mode.startswith('partial'):
                raise ValueError('original-failure')
        try:
            final_custody(work, lambda: ['after-failure'] if 'custody' in mode else [], m, r,
                          lambda: saved.append(copy.deepcopy(m)))
        except (ValueError, AssertionError):
            assert mode != 'complete-negative'
        assert saved and m['finalCustodyAttempted'] is True and m['qualified'] is False
        assert m['campaignComplete'] is (not mode.startswith('partial'))
        assert m['finalCustodyVerified'] is (mode == 'complete-negative')
        assert bool(m['primaryFailure']) is mode.startswith('partial')
        assert bool(m['custodyFailures']) is ('custody' in mode)
        count += 1
    print(f'{count} missing/stale/foreign/ELF/packet/environment/finally controls passed; no source compilation')
