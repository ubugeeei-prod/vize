"""One 3838 preserved-image diagnostic campaign; no build or latency qualification."""
import os
from pathlib import Path
import shutil
import subprocess
import json
import re
from bindings import (ALLOCATOR, ALLOCATOR_HASH, BASE, BOUNDARIES, GOLDENS, HEAD, IMAGES, INPUT_HASH,
    OBSERVER, OBSERVER_HASH, PRIMARY, REFERENCE, REPO, TREE, artifact_binding, assembly_bytes,
    file_hash, image_binding, native_boundary, primary_archive, reference_oracle, safe_zip, sha, unique_json)

PREFIX = 'tools/benchmarks/observations/tsrx-no-map-instructions/'
WORKFLOW = '.github/workflows/tsrx-no-map-instructions.yml'
OWN = [PREFIX + name for name in ['observe.py', 'bindings.py', 'custody.py', 'controls.py']] + [WORKFLOW]
SNAPSHOT = ['Cargo.toml', 'Cargo.lock', '.cargo/config.toml', 'rust-toolchain.toml',
    'davinci/vize_l0/Cargo.toml', 'davinci/vize_l4/Cargo.toml', 'davinci/vize_l0/src/string_builder/text_buf.rs',
    'davinci/vize_l0/src/js_string.rs', 'davinci/vize_l4/src/lang/tsrx.rs',
    'davinci/vize_l4/src/lang/tsrx/dom.rs', 'davinci/vize_l4/src/lang/tsrx/erase.rs',
    'davinci/vize_l4/src/lang/tsrx/names.rs', 'davinci/vize_l4/src/lang/tsrx/props.rs',
    'davinci/vize_l4/src/targets/dom/artifact/buf.rs', 'davinci/vize_l4/src/targets/dom/artifact/buf/links.rs',
    'davinci/vize_l4/src/targets/dom/artifact/buf/recorded.rs', 'davinci/vize_l4/src/targets/dom/artifact/links/static_tree.rs',
    'davinci/vize_l4/src/targets/dom/artifact/run.rs', 'davinci/vize_l4/src/write.rs',
    'davinci/vize_l4/src/write/document.rs', ALLOCATOR]
HEAD_ONLY = ['davinci/vize_l4/src/targets/dom/module_links.rs', 'davinci/vize_l4/src/write/document/partial.rs',
             'davinci/vize_l4/src/write/source_map/partial.rs',
             'tools/benchmarks/scripts/tsrx-no-map-observation.ts', OBSERVER]

EXTRA_SNAPSHOT = ['davinci/vize_l4/src/targets/dom/artifact/buf/recorded_spans.rs',
    'davinci/vize_l4/src/targets/dom.rs',
    'davinci/vize_l4/src/targets/dom/artifact/buf/preamble.rs',
    'docs/davinci/plan/storage-inventory.tsv']
EXTRA_HEAD_ONLY = ['davinci/vize_l4/src/targets/dom/render_capacity.rs',
    'davinci/vize_l4/src/targets/dom/artifact/buf/preamble/capacity.rs']

class Campaign:
    def __init__(self, source, out, driver):
        self.source, self.out, self.driver = source, out, driver
        self.raw, self.preserved = out / 'raw', out / 'preserved'
        self.raw.mkdir(); self.preserved.mkdir()
        self.labels, self.paths, self.source_files = set(), {}, {}
        self.boundaries, self.symbols, self.oracle, self.goldens = [], {}, None, None
        self.driver_sha = os.environ.get('GITHUB_WORKFLOW_SHA')
        self.manifest = {'schema': 1, 'driver': self.driver_sha, 'sourceBase': BASE, 'sourceHead': HEAD, 'sourceTree': TREE,
            'primary': PRIMARY, 'reference': REFERENCE, 'captureComplete': False, 'campaignComplete': False,
            'primaryFailure': None, 'finalCustodyAttempted': False, 'finalCustodyVerified': False,
            'finalCustodyChecksPassed': False, 'custodyFailures': [], 'afterStatus': 'incomplete',
            'diagnosticOnly': True, 'performanceQualified': False, 'guardUnproven': True,
            'timingObservation': False, 'binaryRebuild': False, 'shippingArtifactSizeQualified': False,
            'primaryCampaignComplete': False, 'primaryNativeObserverExecutions': 0,
            'heapWindowsObserved': 0, 'missingHeapWindows': 120, 'headHeapImageAvailable': False,
            'referenceCredit': 'immutable original base ELF/input/observer and base code packets only; no old head cost, heap or latency credit',
            'scope': 'original exact public whole-compile instruction windows including callees; all original positive cells/warmups retained; original standalone-symbol guards stay red when unproved',
            'sources': [], 'fixtures': [], 'driverSources': {}, 'images': {}, 'boundaries': self.boundaries,
            'symbols': self.symbols,
            'packetsVerifiedBeforeIr': False, 'sourceAndImageCustodyBeforeWindows': False}

    def command(self, label, args, timeout=240, download=None):
        assert label not in self.labels, 'duplicate raw command label'
        self.labels.add(label)
        args = [str(value) for value in args]
        prefix = self.raw / label
        try:
            if download is None:
                result = subprocess.run(args, capture_output=True, timeout=timeout)
            else:
                with Path(download).open('wb') as stream:
                    result = subprocess.run(args, stdout=stream, stderr=subprocess.PIPE, timeout=timeout)
        except subprocess.TimeoutExpired as error:
            prefix.with_suffix('.stdout').write_bytes(error.stdout or b'')
            prefix.with_suffix('.stderr').write_bytes(error.stderr or b'')
            prefix.with_suffix('.status.json').write_text(json.dumps({'argv': args, 'timeout': timeout}) + '\n')
            raise
        prefix.with_suffix('.stdout').write_bytes(result.stdout if download is None else json.dumps({'path': Path(download).name, 'bytes': Path(download).stat().st_size, 'sha256': file_hash(download)}).encode() + b'\n')
        prefix.with_suffix('.stderr').write_bytes(result.stderr)
        prefix.with_suffix('.status.json').write_text(json.dumps({'argv': args, 'returncode': result.returncode}) + '\n')
        assert result.returncode == 0, label + ': ' + result.stderr.decode(errors='replace')
        return result.stdout if download is None else b''

    def git(self, label, *args):
        return self.command(label, ['git', '-C', self.source, *args])

    def initialize(self):
        assert self.driver_sha and re.fullmatch('[0-9a-f]{40}', self.driver_sha)
        own_root = self.driver.parent
        assert self.command('driver-head', ['git', '-C', own_root, 'rev-parse', 'HEAD']).decode().strip() == self.driver_sha
        self.manifest['driverTree'] = self.command('driver-tree', ['git', '-C', own_root, 'rev-parse', 'HEAD^{tree}']).decode().strip()
        assert self.command('driver-clean', ['git', '-C', own_root, 'status', '--porcelain']).strip() == b''
        for index, name in enumerate(OWN):
            data = self.command(f'driver-source-{index}', ['git', '-C', own_root, 'show', self.driver_sha + ':' + name])
            physical = (own_root / name.rsplit('/', 1)[1]) if name != WORKFLOW else self.driver.parents[4] / WORKFLOW
            assert physical.read_bytes() == data
            self.paths[physical] = sha(data); self.manifest['driverSources'][name] = sha(data)
        assert self.git('source-head', 'rev-parse', 'HEAD').decode().strip() == HEAD
        assert self.git('source-tree', 'rev-parse', 'HEAD^{tree}').decode().strip() == TREE
        assert self.git('source-clean', 'status', '--porcelain').strip() == b''
        self.git('source-ancestry', 'merge-base', '--is-ancestor', BASE, HEAD)
        for side, commit in [('base', BASE), ('head', HEAD)]:
            for index, name in enumerate(SNAPSHOT + HEAD_ONLY + EXTRA_SNAPSHOT + EXTRA_HEAD_ONLY):
                if side == 'base' and name in HEAD_ONLY + EXTRA_HEAD_ONLY:
                    assert not self.git(f'{side}-absent-{index}', 'ls-tree', '--name-only', commit, '--', name).strip()
                    self.manifest['sources'].append({'side': side, 'path': name, 'absent': True})
                    continue
                data = self.git(f'{side}-source-{index}', 'show', commit + ':' + name)
                destination = self.out / 'sources' / side / name
                destination.parent.mkdir(parents=True, exist_ok=True); destination.write_bytes(data)
                self.paths[destination] = sha(data)
                self.manifest['sources'].append({'side': side, 'path': name, 'sha256': sha(data)})
                if side == 'head':
                    assert (self.source / name).read_bytes() == data
                    self.source_files[name] = sha(data)
        for name in ['Cargo.toml', 'Cargo.lock', '.cargo/config.toml', 'rust-toolchain.toml', 'davinci/vize_l0/Cargo.toml', 'davinci/vize_l4/Cargo.toml']:
            assert (self.out / 'sources/base' / name).read_bytes() == (self.source / name).read_bytes(), 'changed build recipe'
        for filename, expected in [(OBSERVER, OBSERVER_HASH), (ALLOCATOR, ALLOCATOR_HASH)]:
            assert sha((self.source / filename).read_bytes()) == expected
            assert sha(self.git('reference-source-' + ('observer' if filename == OBSERVER else 'allocator'), 'show', REFERENCE['sha'] + ':' + filename)) == expected
        producer = (self.source / 'tools/benchmarks/scripts/tsrx-no-map-observation.ts').read_text()
        assert 'independent targets must start empty' in producer and 'fs.existsSync(env.CARGO_TARGET_DIR)' in producer
        assert 'fs.writeFileSync(path.join(directory, "main.rs"), observer)' in producer
        self.manifest['originalProducerSourceWitness'] = {'path': 'tools/benchmarks/scripts/tsrx-no-map-observation.ts', 'sha256': sha(producer.encode()),
            'limits': 'immutable source asserts no preexisting target and stages the pinned observer before successful build receipts; original partial artifact has no separate target-empty receipt or final-source custody, so this remains diagnostic evidence'}
        assert self.command('valgrind-version', ['valgrind', '--version']).decode().strip() == 'valgrind-3.22.0'
        self.command('host', ['uname', '-a']); self.command('packages', ['dpkg-query', '-W', 'valgrind', 'binutils', 'libc6'])
        archives = {}
        for name, binding in [('primary', PRIMARY), ('reference', REFERENCE)]:
            metadata = unique_json(self.command(name + '-metadata', ['gh', 'api', f'repos/{REPO}/actions/artifacts/{binding["id"]}']))
            run = unique_json(self.command(name + '-run', ['gh', 'api', f'repos/{REPO}/actions/runs/{binding["run"]}']))
            artifact_binding(metadata, run, binding)
            path = self.out / (name + '.zip')
            self.command(name + '-download', ['gh', 'api', f'repos/{REPO}/actions/artifacts/{binding["id"]}/zip'], download=path)
            archives[name] = safe_zip(path, binding); self.paths[path] = binding['digest']
        try:
            self.manifest['primaryBuildReceipt'] = primary_archive(archives['primary'])
            self.oracle, self.goldens = reference_oracle(archives['reference'], archives['primary'])
            for name, expected in IMAGES.items():
                data = archives['primary'].read(name); image_binding(data, expected)
                path = self.preserved / name; path.write_bytes(data); path.chmod(0o755)
                self.paths[path] = expected[0]; self.manifest['images'][name] = {'sha256': expected[0], 'bytes': expected[1]}
            inputs = archives['primary'].read('inputs.json')
            assert sha(inputs) == INPUT_HASH
            (self.preserved / 'inputs.json').write_bytes(inputs); self.paths[self.preserved / 'inputs.json'] = INPUT_HASH
            for erased, packets in self.goldens.items():
                raw_oracle = archives['reference'].read('raw/' + GOLDENS[erased][0])
                assert sha(raw_oracle) == GOLDENS[erased][1]
                (self.preserved / GOLDENS[erased][0]).write_bytes(raw_oracle)
                self.paths[self.preserved / GOLDENS[erased][0]] = GOLDENS[erased][1]
        finally:
            for bundle in archives.values(): bundle.close()
        inputs = unique_json((self.preserved / 'inputs.json').read_bytes())
        assert len(inputs) == 30 and len({name for name, _ in inputs}) == 30
        for index, (name, text) in enumerate(inputs):
            for side, commit in [('base', BASE), ('head', HEAD)]:
                path = 'tests/_fixtures/tsrx/' + name
                data = self.git(f'fixture-{side}-{index:02}', 'show', commit + ':' + path)
                assert data == text.encode()
                destination = self.out / 'sources' / side / path
                destination.parent.mkdir(parents=True, exist_ok=True); destination.write_bytes(data)
                self.paths[destination] = sha(data)
                self.manifest['fixtures'].append({'side': side, 'path': path, 'sha256': sha(data)})
                if side == 'head':
                    assert (self.source / path).read_bytes() == data
                    self.source_files[path] = sha(data)
        for side in ['base', 'head']:
            binary = self.preserved / (side + '-latency')
            named = self.command(side + '-symbols-named', ['nm', '--defined-only', '--print-size', '--numeric-sort', '--demangle', binary]).decode()
            original = self.command(side + '-symbols-original', ['nm', '--defined-only', '--print-size', '--numeric-sort', binary]).decode().splitlines()
            for key, name in BOUNDARIES.items():
                row = native_boundary(named, name, side)
                if row['positiveExtent']:
                    address, size = row['address'], row['size']
                    raw = self.command(side + '-native-' + key.replace('::', '-'), ['objdump', '--disassemble', '--demangle', f'--start-address=0x{address:016x}', f'--stop-address=0x{address + size:x}', binary])
                    row['bodySha256'] = assembly_bytes(raw.decode(), binary.read_bytes(), address, size)
                    row['assemblyBytesVerified'] = True
                else: row['assemblyBytesVerified'] = False
                self.boundaries.append(row)
                if key == 'compile':
                    assert row['positiveExtent'] and row['assemblyBytesVerified'], 'mandatory public compile boundary unproved'
                    found = [line.split(maxsplit=3) for line in original if len(line.split(maxsplit=3)) == 4 and int(line.split()[0], 16) == row['address'] and int(line.split()[1], 16) == row['size']]
                    assert len(found) == 1
                    self.symbols[side] = found[0][3]
                if key == 'dom::module': assert row['positiveExtent'] and row['assemblyBytesVerified'], 'mandatory enclosing module unproved'
        self.manifest['guardUnproven'] = any(row['guardUnproven'] for row in self.boundaries)
        self.manifest['originalStandaloneGuardsPass'] = all(row['positiveExtent'] and row['assemblyBytesVerified'] for row in self.boundaries)
        assert len(self.boundaries) == 8
        self.manifest['captureComplete'] = True
        return inputs

    def custody(self, phase):
        errors = []
        def check(label, operation):
            try: operation()
            except BaseException as error: errors.append(label + ': ' + type(error).__name__ + ': ' + str(error))
        def equal(operation, expected):
            assert operation().decode().strip() == expected
        for suffix, args, expected in [('head', ['rev-parse', 'HEAD'], self.driver_sha),
                ('tree', ['rev-parse', 'HEAD^{tree}'], self.manifest.get('driverTree')),
                ('clean', ['status', '--porcelain'], '')]:
            check('driver-' + suffix, lambda suffix=suffix, args=args, expected=expected: equal(
                lambda: self.command('driver-' + phase + '-' + suffix, ['git', '-C', self.driver.parent, *args]), expected))
        for suffix, args, expected in [('head', ['rev-parse', 'HEAD'], HEAD), ('tree', ['rev-parse', 'HEAD^{tree}'], TREE), ('clean', ['status', '--porcelain'], '')]:
            check('source-' + suffix, lambda suffix=suffix, args=args, expected=expected: equal(
                lambda: self.git('source-' + phase + '-' + suffix, *args), expected))
        for path, digest in self.paths.items():
            check(str(path), lambda path=path, digest=digest: self.check_file(path, digest))
        for name, digest in self.source_files.items():
            check('physical source ' + name, lambda name=name, digest=digest: self.check_file(self.source / name, digest))
        if not self.manifest['captureComplete']: errors.append('source/archive/image capture incomplete')
        return errors

    @staticmethod
    def check_file(path, digest):
        assert Path(path).is_file() and file_hash(path) == digest, 'missing/stale captured file'
