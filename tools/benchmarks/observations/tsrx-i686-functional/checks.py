"""Custody and actual i686 artifact guards; no performance estimator."""
import hashlib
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
MAPPED_TEST = 'write::document::partial::tests::large_32_bit_finish_preserves_original_heap'


def unique_json(text):
    def pairs(entries):
        result = {}
        for key, value in entries:
            assert key not in result, 'duplicate JSON key: ' + key
            result[key] = value
        return result
    return json.loads(text, object_pairs_hook=pairs,
        parse_constant=lambda value: (_ for _ in ()).throw(AssertionError('nonfinite JSON')))


def ordinary_text_source(base_writer, head_writer, base_dom, head_dom):
    assert all(isinstance(value, bytes) for value in [base_writer, head_writer, base_dom, head_dom])
    assert base_writer and base_dom, 'missing original ordinary text source'
    assert head_writer == base_writer, 'ordinary writer differs from the original compact backend'
    assert head_dom.startswith(base_dom), 'ordinary DOM prefix differs from the original compact backend'
    return {'writerSha256': hashlib.sha256(base_writer).hexdigest(), 'writerBytes': len(base_writer),
            'domPrefixSha256': hashlib.sha256(base_dom).hexdigest(), 'domPrefixBytes': len(base_dom)}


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


def actual_compiler(stderr, library_test=False):
    text = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', stderr)
    name = 'vize_l4' if library_test else EXAMPLE
    lines = [line for line in text.splitlines() if 'Running ' in line and '--crate-name ' + name + ' ' in line]
    if library_test:
        lines = [line for line in lines if re.search(r' --test(?: |`)', line)]
    assert len(lines) == 1
    command = lines[0].split('Running ', 1)[1]
    assert command.startswith('`') and command.endswith('`')
    args = shlex.split(command[1:-1])
    assert Path(args[0]).name == 'rustc' and args[args.index('--crate-name') + 1] == name
    assert ('--test' in args) is library_test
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


def actual_libtest_executable(output, metadata, root, target, metadata_target):
    root, target = root.resolve(strict=True), target.resolve(strict=True)
    assert Path(metadata['workspace_root']).resolve() == root
    assert Path(metadata['target_directory']).resolve() == metadata_target.resolve(strict=True)
    packages = [p for p in metadata['packages'] if p['name'] == 'vize_l4']
    assert len(packages) == 1
    package = packages[0]
    assert package['source'] is None and metadata['workspace_members'].count(package['id']) == 1
    assert Path(package['manifest_path']).resolve() == root / 'davinci/vize_l4/Cargo.toml'
    libraries = [t for t in package['targets'] if t['name'] == 'vize_l4' and t['kind'] == ['lib']]
    assert len(libraries) == 1
    library = libraries[0]
    assert library['crate_types'] == ['lib'] and library['edition'] == '2024'
    assert Path(library['src_path']).resolve() == root / 'davinci/vize_l4/src/lib.rs'
    rows = [unique_json(line) for line in output.splitlines() if line.strip()]
    finished = [row for row in rows if row.get('reason') == 'build-finished']
    assert len(finished) == 1 and finished[0]['success'] is True
    artifacts = [row for row in rows if row.get('reason') == 'compiler-artifact'
                 and row.get('target', {}).get('name') == 'vize_l4'
                 and row.get('profile', {}).get('test') is True]
    assert len(artifacts) == 1, 'missing/duplicate actual libtest executable'
    artifact = artifacts[0]
    assert artifact['package_id'] == package['id'] and artifact['manifest_path'] == package['manifest_path']
    assert artifact['target'] == library and artifact['features'] == ['typescript']
    assert artifact['profile'] == {**PROFILE, 'test': True} and artifact['fresh'] is False
    executable = Path(artifact['executable']).resolve(strict=True)
    assert executable.is_file() and executable.is_relative_to(target / TARGET / 'ci-opt')
    assert re.fullmatch(r'vize_l4-[0-9a-f]+', executable.name)
    assert artifact['filenames'] == [artifact['executable']]
    return executable, package, artifact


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


def mapped32_receipts(stdout, stderr):
    assert len(re.findall(r'^running 1 test$', stdout, re.M)) == 1, 'expected one actual libtest'
    assert len(re.findall(r'^test ' + re.escape(MAPPED_TEST) + r' \.\.\. ok$', stdout, re.M)) == 1
    summaries = re.findall(r'^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out;', stdout, re.M)
    assert len(summaries) == 1 and summaries[0][:4] == ('1', '0', '0', '0')
    prefix = 'MAPPED32_RECEIPT '
    lines = [line for line in stderr.splitlines() if line.startswith(prefix)]
    assert len(lines) == 4 and stderr.count('MAPPED32_RECEIPT') == 4, 'missing/duplicate capacity receipts'
    rows = [unique_json(line[len(prefix):]) for line in lines]
    source = "export const 雪 = '🌸';\n"
    links, offset = [], 0
    for scalar in source:
        end = offset + len(scalar.encode())
        links.append({'generated': [offset, end], 'authored': [offset, end], 'name': None, 'segment': True})
        offset = end
    assert offset == 27
    expected = [16777213, 16777214, 16777215, 16778238]
    for row, capacity in zip(rows, expected):
        assert set(row) == {'requestedCapacity', 'capacityBefore', 'capacityAfter', 'pointerBefore', 'pointerAfter', 'text', 'links'}
        assert all(type(row[field]) is int for field in ['requestedCapacity', 'capacityBefore', 'capacityAfter', 'pointerBefore', 'pointerAfter'])
        assert row['requestedCapacity'] == row['capacityBefore'] == row['capacityAfter'] == capacity, 'lost original capacity'
        assert 0 < row['pointerBefore'] == row['pointerAfter'] <= 0xffffffff, 'lost actual32bit heap pointer'
        assert isinstance(row['links'], list)
        for link in row['links']:
            assert isinstance(link, dict) and set(link) == {'generated', 'authored', 'name', 'segment'}
            assert link['name'] is None and link['segment'] is True
            for field in ['generated', 'authored']:
                assert isinstance(link[field], list) and len(link[field]) == 2
                assert all(type(value) is int for value in link[field])
        assert row['text'] == source and row['links'] == links, 'full UTF8 or scalar-link packet changed'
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
    writer, dom = b'original compact writer\n', b'original ordinary DOM emitter\n'
    witness = ordinary_text_source(writer, writer, dom, dom + b'mapped-only tail\n')
    assert witness == {'writerSha256': hashlib.sha256(writer).hexdigest(), 'writerBytes': len(writer),
                       'domPrefixSha256': hashlib.sha256(dom).hexdigest(), 'domPrefixBytes': len(dom)}
    ordinary_text_source(writer, writer, dom, dom)
    for values in [
        (b'', b'', dom, dom), (writer, writer, b'', dom),
        (writer, writer + b'changed', dom, dom), (writer, writer, dom, dom[:-1]),
        (writer, writer, dom, b'changed' + dom), (writer, writer, dom, dom.replace(b'DOM', b'JSX')),
        (None, writer, dom, dom), (writer, writer, dom, dom.decode()),
    ]:
        rejects(lambda values=values: ordinary_text_source(*values))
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
    libline = line.replace('--crate-name tsrx_no_map_observer ', '--crate-name vize_l4 ')[:-1] + ' --test`'
    actual_compiler(libline, library_test=True)
    rejects(lambda: actual_compiler(libline.replace(' --test`', '`'), library_test=True))
    rejects(lambda: actual_compiler(libline.replace('i686-', 'x86_64-'), library_test=True))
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
        library = {'name': 'vize_l4', 'kind': ['lib'], 'crate_types': ['lib'], 'edition': '2024',
                   'src_path': str(root / 'davinci/vize_l4/src/lib.rs')}
        package['targets'].append(library)
        libtarget = root / 'target-libtest'; fresh_target(libtarget)
        libexec = libtarget / TARGET / 'ci-opt/build/vize_l4/0123456789abcdef/out/vize_l4-0123456789abcdef'
        libexec.parent.mkdir(parents=True); libexec.write_bytes(native)
        libartifact = {**artifact, 'target': library, 'profile': {**PROFILE, 'test': True},
                       'executable': str(libexec), 'filenames': [str(libexec)]}
        actual_libtest_executable(output(libartifact), metadata, root, libtarget, meta)
        for field, value in [('fresh', True), ('features', []), ('profile', PROFILE), ('target', example)]:
            rejects(lambda field=field, value=value: actual_libtest_executable(output({**libartifact, field: value}), metadata, root, libtarget, meta))
        foreign = root / 'foreign-target' / TARGET / 'ci-opt/build/vize_l4/0123456789abcdef/out/vize_l4-0123456789abcdef'
        foreign.parent.mkdir(parents=True); foreign.write_bytes(native)
        rejects(lambda: actual_libtest_executable(output({**libartifact, 'executable': str(foreign), 'filenames': [str(foreign)]}), metadata, root, libtarget, meta))
        rejects(lambda: actual_libtest_executable(output(libartifact) + '\n' + json.dumps(libartifact), metadata, root, libtarget, meta))
    source = "export const 雪 = '🌸';\n"
    utf8 = source.encode(); boundaries = [i for i, byte in enumerate(utf8) if byte & 0xc0 != 0x80] + [len(utf8)]
    links = [{'generated': [a, b], 'authored': [a, b], 'name': None, 'segment': True}
             for a, b in zip(boundaries, boundaries[1:])]
    receipts = [{'requestedCapacity': cap, 'capacityBefore': cap, 'capacityAfter': cap,
        'pointerBefore': 4096 + i * 32, 'pointerAfter': 4096 + i * 32, 'text': source, 'links': links}
        for i, cap in enumerate([16777213, 16777214, 16777215, 16778238])]
    test_stdout = ('running 1 test\ntest ' + MAPPED_TEST + ' ... ok\n'
                   'test result: ok. 1 passed; 0 failed; 0 ignored; 0 measured; 194 filtered out;\n')
    def receipt_stderr(rows):
        return '\n'.join('MAPPED32_RECEIPT ' + json.dumps(row) for row in rows)
    mapped32_receipts(test_stdout, receipt_stderr(receipts))
    for field, value in [('capacityAfter', 123), ('pointerAfter', 123), ('text', 'changed'), ('pointerBefore', 0x100000000)]:
        bad = copy.deepcopy(receipts); bad[0][field] = value
        rejects(lambda bad=bad: mapped32_receipts(test_stdout, receipt_stderr(bad)))
    for field, value in [('segment', 1), ('authored', [1, 2])]:
        bad = copy.deepcopy(receipts); bad[0]['links'][0][field] = value
        rejects(lambda bad=bad: mapped32_receipts(test_stdout, receipt_stderr(bad)))
    for rows in [receipts[:3], receipts + receipts[:1], receipts[::-1]]:
        rejects(lambda rows=rows: mapped32_receipts(test_stdout, receipt_stderr(rows)))
    rejects(lambda: mapped32_receipts(test_stdout.replace('running 1 test', 'running 0 tests'), receipt_stderr(receipts)))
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
