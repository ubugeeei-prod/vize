"""Immutable artifact/source/ELF guards for an explicitly unqualified diagnostic."""
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import shlex
import struct
import zipfile

REPO = 'ubugeeei-prod/vize'
BASE = '70d043ca33307ce285157ed39a3f9ddc9bd62e4f'
HEAD = '3838e7835178b41084763c0ed6df767e47dfea01'
TREE = '98c8189799e1722fcf44bf55cb54abf896673e1a'
PRIMARY = {'id': 15921878183, 'run': 47492887916, 'sha': HEAD, 'bytes': 7753764,
           'digest': '355f430374f43125d475f92fc140105e8de8d28acd51cceb26654b31ea070b63'}
REFERENCE = {'id': 15904286141, 'run': 47452549153, 'sha': 'e1c05a47217a8b7ca8a518ffd58231c9253bd55c', 'bytes': 10461166,
             'digest': '97301fed6b9ba5511f4ed0770881c52b059632fb6c238f5b60e83b529cd507fc'}
IMAGES = {'base-latency': ('374b0b40afb29f571a12eb37aa2b83ff8c6ec63fcb2733da3adb3f04bf89060d', 6949359),
          'base-allocations': ('2c13799685f2a73f4cf9908a3bee5960b18a8c3c83e70eac3f5b421376322a0d', 7073102),
          'head-latency': ('35d93c762fa6b77de3fa2a917d346da98fe95550d69a161666fcb8c961187027', 7570780)}
INPUT_HASH = '2a324c180b777e07aefd3426bf1ea709b163534c2beda3df3e3b52e59be815c8'
OBSERVER = 'tools/benchmarks/scripts/tsrx-no-map-observer.rs.txt'
OBSERVER_HASH = 'a69885081228b94183bcce4213a9f4837038637779d0f9b3a5184cac5b80e6ba'
ALLOCATOR = 'tools/benchmarks/scripts/content-mapper-normalize-alloc.rs.txt'
ALLOCATOR_HASH = 'f5b126d4dc54a930e7b0c1877934887b2df5cab6cdb9f625bef9e4d22ba25e59'
REPORT_HASH = 'faa1305ea22e96704fa098c42c9e5a8bf786ba863ff6d6d089485fd2a1df00f1'
GOLDENS = {False: ('verify-base.stdout', '15325e208a84f6c403bfc7bf2ef72d73cc0ca1a33a31498c1d4ea77d96584f85'),
           True: ('erasure-verify-base.stdout', '62c6dc629173b5116751cb520b1e8e35c8fea305ea37b7bf10ec47546c119cb7')}
PRIMARY_LABELS = ['ancestry', 'assembly-base-compile', 'assembly-base-dom-definition', 'assembly-base-dom-module',
    'assembly-base-erase-erase', 'assembly-head-compile', 'assembly-head-dom-module', 'base-sha', 'build-base-allocations',
    'build-base-latency', 'build-head-latency', 'cargo', 'clean-base', 'clean-head', 'head-sha', 'rustc',
    'size-base-observer', 'size-head-observer', 'symbols-base-observer', 'symbols-head-observer']
BOUNDARIES = {'compile': 'vize_l4::lang::tsrx::compile', 'dom::module': 'vize_l4::lang::tsrx::dom::module',
              'dom::definition': 'vize_l4::lang::tsrx::dom::definition', 'erase::erase': 'vize_l4::lang::tsrx::erase::erase'}

def sha(data): return hashlib.sha256(data).hexdigest()
def file_hash(path):
    with Path(path).open('rb') as stream: return hashlib.file_digest(stream, 'sha256').hexdigest()
def unique_json(data):
    def pairs(entries):
        result = {}
        for key, value in entries:
            assert key not in result, 'duplicate JSON key'
            result[key] = value
        return result
    return json.loads(data, object_pairs_hook=pairs, parse_constant=lambda value: (_ for _ in ()).throw(AssertionError('nonfinite JSON')))

def artifact_binding(artifact, run, expected):
    assert artifact['id'] == expected['id'] and artifact['expired'] is False
    assert artifact['size_in_bytes'] == expected['bytes'] and artifact['digest'] == 'sha256:' + expected['digest']
    assert artifact['url'] == f'https://api.github.com/repos/{REPO}/actions/artifacts/{expected["id"]}'
    assert artifact['archive_download_url'] == artifact['url'] + '/zip'
    assert artifact['workflow_run']['id'] == expected['run'] and artifact['workflow_run']['head_sha'] == expected['sha']
    assert artifact['workflow_run']['repository_id'] == artifact['workflow_run']['head_repository_id'] == 1123610216
    assert (run['id'], run['head_sha'], run['run_attempt'], run['status'], run['path']) == (expected['run'], expected['sha'], 1, 'completed', '.github/workflows/08-rspack.yml')
    assert run['event'] == 'pull_request' and run['conclusion'] in {'success', 'failure'}
    assert run['repository']['full_name'] == run['head_repository']['full_name'] == REPO

def safe_zip(path, expected):
    assert Path(path).is_file() and Path(path).stat().st_size == expected['bytes'] and file_hash(path) == expected['digest'], 'missing/stale archive'
    bundle = zipfile.ZipFile(path)
    seen = set()
    for entry in bundle.infolist():
        name = PurePosixPath(entry.filename)
        assert entry.filename not in seen and not name.is_absolute() and '..' not in name.parts and '\\' not in entry.filename
        assert (entry.external_attr >> 16) & 0o170000 != 0o120000, 'symlink ZIP entry'
        seen.add(entry.filename)
    return bundle

def image_binding(data, expected):
    assert len(data) == expected[1] and sha(data) == expected[0], 'missing/stale/foreign image'
    assert data[:6] == b'\x7fELF\x02\x01' and struct.unpack_from('<H', data, 18)[0] == 62

def function_bytes(data, address, size):
    image_binding(data, (sha(data), len(data)))
    table = struct.unpack_from('<Q', data, 40)[0]
    width, count = struct.unpack_from('<HH', data, 58)
    assert width == 64 and count > 0
    sections = [struct.unpack_from('<IIQQQQIIQQ', data, table + width * index) for index in range(count)]
    owners = []
    for section in sections:
        if section[1] != 2: continue
        assert section[9] == 24
        for at in range(section[4], section[4] + section[5], 24):
            _, info, _, owner, start, length = struct.unpack_from('<IBBHQQ', data, at)
            if info & 15 == 2 and (start, length) == (address, size): owners.append(owner)
    assert owners and len(set(owners)) == 1, 'extent absent from actual ELF function table'
    section = sections[owners[0]]
    assert section[1] == 1 and section[3] <= address and address + size <= section[3] + section[5]
    offset = section[4] + address - section[3]
    return data[offset:offset + size]

def assembly_bytes(text, data, address, size):
    recovered, cursor = bytearray(), address
    for line in text.splitlines():
        match = re.match(r'^\s*([0-9a-f]+):\s+((?:[0-9a-f]{2}(?:[ \t]+|$))+)', line)
        if match:
            assert int(match[1], 16) == cursor, 'foreign/gapped disassembly'
            value = bytes.fromhex(match[2]); recovered.extend(value); cursor += len(value)
    assert bytes(recovered) == function_bytes(data, address, size), 'disassembly differs from physical ELF'
    return sha(bytes(recovered))

def compiler_flags(text, heap):
    lines = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', text).splitlines()
    lines = [line for line in lines if 'Running ' in line and '--crate-name tsrx_no_map_observer ' in line]
    assert len(lines) == 1
    command = lines[0].split('Running ', 1)[1]
    assert command.startswith('`') and command.endswith('`')
    args = shlex.split(command[1:-1])
    assert PurePosixPath(args[0]).name == 'rustc' and '--edition=2024' in args
    codegen, cfg = {}, []
    iterator = iter(args[1:])
    for arg in iterator:
        if arg == '-C' or arg.startswith('-C'):
            value = next(iterator) if arg == '-C' else arg[2:]
            key, value = value.split('=', 1)
            assert key not in codegen
            codegen[key] = value
        elif arg == '--cfg' or arg.startswith('--cfg='):
            cfg.append(next(iterator) if arg == '--cfg' else arg.split('=', 1)[1])
    assert all(codegen.get(key) == value for key, value in {'opt-level': '3', 'lto': 'thin', 'codegen-units': '16', 'linker': 'clang', 'strip': 'debuginfo'}.items())
    assert sorted(cfg) == sorted(['feature="typescript"'] + (['tsrx_observe_alloc'] if heap else []))
    assert codegen['link-arg'].endswith('/wild-install/wild')
    return lines[0]

def primary_archive(bundle):
    expected = set(IMAGES) | {'inputs.json'} | {f'raw/{label}.{suffix}' for label in PRIMARY_LABELS for suffix in ['json', 'stdout', 'stderr']}
    assert set(bundle.namelist()) == expected and len(bundle.namelist()) == 64, 'primary census mismatch'
    statuses = {}
    for label in PRIMARY_LABELS:
        row = unique_json(bundle.read('raw/' + label + '.json'))
        assert row['status'] == 0 and row['signal'] is row['error'] is None
        assert row['rustupToolchain'] == '1.100.0' and row['rustflags'] is row['encodedRustflags'] is None
        assert PurePosixPath(row['cwd']).is_absolute() and '..' not in PurePosixPath(row['cwd']).parts
        statuses[label] = row
    assert bundle.read('raw/base-sha.stdout').decode().strip() == BASE and bundle.read('raw/head-sha.stdout').decode().strip() == HEAD
    assert not bundle.read('raw/clean-base.stdout').strip() and not bundle.read('raw/clean-head.stdout').strip()
    assert statuses['ancestry']['args'] == ['merge-base', '--is-ancestor', BASE, HEAD]
    for key in ['rustc', 'cargo']:
        text = bundle.read('raw/' + key + '.stdout').decode()
        assert re.search(r'^release: 1\.100\.0$', text, re.M)
    assert b'commit-hash: 0ef1bc386059596dada8fb65b50425aab2ea637a' in bundle.read('raw/rustc.stdout')
    commands = {}
    targets = {}
    for label in ['build-base-latency', 'build-base-allocations', 'build-head-latency']:
        side, flavor = ('head' if 'head' in label else 'base'), ('allocations' if 'allocations' in label else 'latency')
        expected_args = ['rustc', '--verbose', '--locked', '--profile', 'ci-opt', '-p', 'vize_l4', '--features', 'typescript', '--example', 'tsrx_no_map_observer', '--', '--check-cfg=cfg(tsrx_observe_alloc)']
        if flavor == 'allocations': expected_args.append('--cfg=tsrx_observe_alloc')
        row = statuses[label]
        assert row['program'] == 'cargo' and row['args'] == expected_args
        assert row['cwd'].endswith('/' + side) and row['target'].endswith('/target-' + side)
        if side in targets: assert targets[side] == row['target']
        targets[side] = row['target']
        commands[label] = compiler_flags(bundle.read('raw/' + label + '.stderr').decode(), flavor == 'allocations')
    assert targets['base'] != targets['head']
    assert sha(bundle.read('inputs.json')) == INPUT_HASH
    for name, expected in IMAGES.items(): image_binding(bundle.read(name), expected)
    for side, key in [('base', 'compile'), ('base', 'dom::module'), ('base', 'dom::definition'), ('base', 'erase::erase'), ('head', 'compile'), ('head', 'dom::module')]:
        label = 'assembly-' + side + '-' + key.replace('::', '-')
        guard = native_boundary(bundle.read('raw/symbols-' + side + '-observer.stdout').decode(), BOUNDARIES[key], side)
        assert guard['positiveExtent'] and not guard['guardUnproven']
        args = statuses[label]['args']
        assert statuses[label]['program'] == 'objdump' and args[:2] == ['--disassemble', '--demangle']
        assert int(args[2].split('=', 1)[1], 16) == guard['address'] and int(args[3].split('=', 1)[1], 16) == guard['address'] + guard['size']
        assert args[4].endswith('/' + side + '-latency')
        assembly_bytes(bundle.read('raw/' + label + '.stdout').decode(), bundle.read(side + '-latency'), guard['address'], guard['size'])
    return {'successfulReceipts': 20, 'members': 64, 'compilerCommands': commands, 'sourceTargets': targets,
            'freshTargetEvidence': 'source-specific targets and original strict producer pre-build assertions; no new build, no independent before-target receipt or CargoJSON existed in the primary recipe'}

def reference_oracle(bundle, primary):
    report_bytes = bundle.read('report.json')
    assert sha(report_bytes) == REPORT_HASH
    report = unique_json(report_bytes)
    assert (report['baseSha'], report['headSha']) == (BASE, REFERENCE['sha'])
    assert report['profile'] == 'ci-opt' and report['features'] == ['typescript']
    assert report['observerSha256'] == OBSERVER_HASH and report['allocatorSha256'] == ALLOCATOR_HASH
    assert bundle.read('base-latency') == primary.read('base-latency') and bundle.read('inputs.json') == primary.read('inputs.json')
    assert report['artifactHashes']['base-latency'] == IMAGES['base-latency'][0] and report['inputSha256'] == INPUT_HASH
    variants, goldens = {}, {}
    for erased, (name, digest) in GOLDENS.items():
        raw = bundle.read('raw/' + name)
        assert sha(raw) == digest
        packets = unique_json(raw)
        assert len(packets) == 30 and all(isinstance(row, list) and len(row) == 2 and all(isinstance(v, str) for v in row) for row in packets)
        variant = report['erasure'] if erased else report
        expected = [{'name': name, 'sha256': sha(code.encode())} for name, code in packets]
        assert variant['outputHashes'] == expected and variant['codeBytes'] == sum(len(code.encode()) for _, code in packets)
        variants[erased] = {'options': {'target': 'dom', 'sourceMap': False, 'eraseTypes': erased}, 'outputHashes': expected, 'codeBytes': variant['codeBytes']}
        goldens[erased] = packets
    return {'erasure': variants[True], **variants[False]}, goldens

def native_boundary(text, name, side):
    found = [line.split(maxsplit=3) for line in text.splitlines() if line.endswith(' ' + name)]
    if len(found) != 1:
        return {'side': side, 'name': name, 'matches': len(found), 'positiveExtent': False, 'guardUnproven': True, 'address': None, 'size': None}
    address, size = int(found[0][0], 16), int(found[0][1], 16)
    valid = address > 0 and size > 0 and address + size <= (1 << 53) - 1
    return {'side': side, 'name': name, 'matches': 1, 'positiveExtent': valid, 'guardUnproven': not valid, 'address': address, 'size': size}

def final_gate(failures, boundaries):
    assert len(boundaries) == 8 and {(row['side'], row['name']) for row in boundaries} == {(side, name) for side in ['base', 'head'] for name in BOUNDARIES.values()}
    assert not failures and all(row['positiveExtent'] and row.get('assemblyBytesVerified') and not row['guardUnproven'] for row in boundaries), 'diagnostic remains unqualified: retained cost failures or unproved original standalone guards'

def finish(work, check, manifest, save):
    primary = None
    try:
        work()
        manifest['campaignComplete'] = True
    except BaseException as error:
        primary = error
        manifest['primaryFailure'] = {'type': type(error).__name__, 'message': str(error)}
    finally:
        manifest['finalCustodyAttempted'] = True
        try: errors = check()
        except BaseException as error: errors = [f'{type(error).__name__}: {error}']
        manifest['custodyFailures'] = errors
        manifest['finalCustodyChecksPassed'] = not errors
        manifest['finalCustodyVerified'] = bool(manifest.get('campaignComplete') and not errors and manifest.get('captureComplete'))
        manifest['afterStatus'] = 'custody-failed' if errors else ('complete' if manifest.get('campaignComplete') else 'incomplete')
        manifest['performanceQualified'] = False
        save()
    if primary is not None: raise primary
    assert manifest['finalCustodyVerified'], 'final source/image custody unproved'
