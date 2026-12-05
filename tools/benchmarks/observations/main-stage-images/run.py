#!/usr/bin/env python3
"""First D78 stage campaign and separate, zero-execution 652 image custody.

No producer or measurement helper is patched. All native observations remain the
original collector's four formatter / 104 stage windows, in its original order.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import struct
import subprocess
import sys
import tomllib
import traceback
import zipfile

MAIN = 'd78b5da8df215a2695990bfae4c05cc57f5217e6'
MAIN_TREE = '06ec73bcc03b71467427d376a0445091003d7ece'
CANDIDATE = '65234d390bcaf2ec47fa449d8d92b14cdecedbba'
CANDIDATE_TREE = '1e41075d53156ca8fe9528cbff877244132df000'
PR_SOURCE = '004e50274f8016a6df43b0213067386d597e932c'
OLD_ELF = '23d08bba336a75911b09f474c1a161c90b5592e87493fef38e8ec367c9ac7899'
OLD_ZIP = 'a30b54d665081a3b6b00a18c10f8e2427b2d2184c43390faa8eeb6300e655493'
ROOT = Path('/home/runner/_work/vize/vize')
DRIVER_REL = Path('tools/benchmarks/observations/main-stage-images')
WORKFLOW = '.github/workflows/main-stage-images.yml'
DRIVER_FILES = [str(DRIVER_REL / p) for p in ['run.py', 'cargo_tap.py', 'inventory.mjs',
    'controls.py', 'protocol.json', 'own.json']] + [WORKFLOW]
EPOCH = '1795532544'
PACKAGES = 'libc6:amd64\t2.39-0ubuntu8.12\nvalgrind\t1:3.22.0-0ubuntu3'
STAGE = 'tools/benchmarks/scripts/instruction-counts.mjs'
CAPS = 'docs/davinci/plan/instruction-budgets.toml'
FORMATTER_CAPS = 'docs/davinci/plan/formatter-instruction-budgets.toml'
EXPECTED_SUITES = [['davinci_harness', 'selfcheck'], ['vize_armature', 'davinci'],
    ['vize_croquis', 'davinci'], ['vize_atelier_core', 'davinci'],
    ['vize_atelier_dom', 'davinci'], ['vize_atelier_vapor', 'davinci'],
    ['vize_atelier_ssr', 'davinci'], ['vize_atelier_jsx', 'levels'],
    ['vize_l0', 'pass_runtime'], ['vize_l0', 'fact_runtime'],
    ['vize_l1_to_l2', 'davinci_storage'], ['vize_patina', 'davinci_markup'],
    ['vize_musea', 'davinci_art']]


def need(condition, message):
    if not condition:
        raise AssertionError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def file_hash(path):
    h = hashlib.sha256()
    with Path(path).open('rb') as f:
        for block in iter(lambda: f.read(1024 * 1024), b''):
            h.update(block)
    return h.hexdigest()


def write(path, data):
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + '\n')


def official_context(mode):
    keys = ['GITHUB_REPOSITORY', 'GITHUB_RUN_ID', 'GITHUB_RUN_ATTEMPT', 'GITHUB_JOB',
            'GITHUB_WORKFLOW', 'GITHUB_SHA', 'GITHUB_WORKFLOW_REF', 'GITHUB_WORKSPACE', 'RUNNER_NAME']
    result = {key: os.environ[key] for key in keys}
    result['side'] = mode
    need(result['GITHUB_REPOSITORY'] == 'ubugeeei-prod/vize' and result['GITHUB_RUN_ID'].isdigit(),
         'foreign official run context')
    need(result['GITHUB_RUN_ATTEMPT'] == '1', 'only first approved attempt')
    need(result['GITHUB_WORKSPACE'] == str(ROOT), 'foreign workflow workspace')
    return result


def verify_workflow_campaign(before, report, context, prior_status):
    need(before['context'] == context and report['context'] == context, 'stale/foreign campaign context')
    need(before['mode'] == report['mode'] == context['side'], 'foreign side')
    source, tree = (MAIN, MAIN_TREE) if context['side'] == 'main' else (CANDIDATE, CANDIDATE_TREE)
    need(before['source'] == report['source'] == source and before['tree'] == report['tree'] == tree,
         'foreign campaign source/tree')
    need(not before['errors'] and report['campaignComplete'] is True and report['finalCustodyVerified'] is True,
         'campaign missing/incomplete/unverified')
    need(prior_status == ('failure' if report['gateFailures'] else 'success'), 'unaccounted workflow step failure')
    return True


def git(root, *args):
    return subprocess.check_output(['git', *args], cwd=root)


def unique_json(raw):
    def pairs(items):
        d = {}
        for key, value in items:
            need(key not in d, 'duplicate JSON key ' + key)
            d[key] = value
        return d
    def nonfinite(value):
        raise ValueError('nonfinite JSON number ' + value)
    return json.loads(raw, object_pairs_hook=pairs, parse_constant=nonfinite)


def reference(directory):
    """Authenticate existing candidate data only; never runs an old executable."""
    directory = Path(directory)
    artifact = unique_json((directory / 'official-artifact.json').read_bytes())
    run = unique_json((directory / 'official-run.json').read_bytes())
    job = unique_json((directory / 'official-job.json').read_bytes())
    need(artifact['id'] == 15924234135 and artifact['workflow_run']['id'] == 47501452356 and
         artifact['workflow_run']['head_sha'] == PR_SOURCE and artifact['expired'] is False and
         artifact['digest'] == 'sha256:' + OLD_ZIP and artifact['size_in_bytes'] == 3110841 and
         artifact['name'] == 'instruction-counts-' + CANDIDATE + '-1', 'wrong official old artifact')
    need(run['id'] == 47501452356 and run['head_sha'] == PR_SOURCE and run['status'] == 'completed' and
         run['conclusion'] == 'failure' and run['run_attempt'] == 1, 'wrong old run')
    need(job['id'] == 145616188871 and job['run_id'] == 47501452356 and
         job['status'] == 'completed' and job['conclusion'] == 'failure', 'wrong old job')
    archive = directory / 'official.zip'
    need(archive.stat().st_size == artifact['size_in_bytes'] and file_hash(archive) == OLD_ZIP, 'wrong old ZIP bytes')
    with zipfile.ZipFile(archive) as z:
        infos = z.infolist()
        names = [i.filename for i in infos]
        need(len(names) == len(set(names)) == 436, 'old ZIP duplicate/missing members')
        for i in infos:
            p = Path(i.filename)
            need(not p.is_absolute() and '..' not in p.parts and '\\' not in i.filename and
                 (i.external_attr >> 16) & 0o170000 != 0o120000, 'unsafe old ZIP member')
        catalog = unique_json(z.read('binaries.json'))
        measurement = unique_json(z.read('measurement.json'))
        need([[r['pkg'], r['bench']] for r in catalog] == EXPECTED_SUITES and
             all(r['fresh'] is False for r in catalog) and catalog[10]['sha256'] == OLD_ELF, 'old catalog mismatch')
        need(measurement['source_commit'] == CANDIDATE and len(measurement['runs']) == 3 and
             all(len(rows) == 104 and rows['s1_to_s2_pass_template_complexity']['instructions'] == 8961
                 for rows in measurement['runs']), 'old counter/source mismatch')
        environment = unique_json(z.read('environment.json'))
        need(environment['dpkg'] == PACKAGES and environment['source_date_epoch'] == EPOCH, 'old runtime recipe mismatch')
        return {'artifact': artifact['id'], 'run': run['id'], 'job': job['id'], 'zipSha256': OLD_ZIP,
                'selectedElfSha256': OLD_ELF, 'measurementSha256': digest(z.read('measurement.json')),
                'environmentSha256': digest(z.read('environment.json')), 'existingIr': [8961, 8961, 8961]}


def fetch_reference(directory):
    """Separate token-scoped archive-retrieval step, outside all Cargo/native env."""
    directory = Path(directory)
    need(not directory.exists(), 'reference output exists')
    directory.mkdir(parents=True)
    for name, endpoint in [('official-artifact.json', 'actions/artifacts/15924234135'),
            ('official-run.json', 'actions/runs/47501452356'),
            ('official-job.json', 'actions/jobs/145616188871'),
            ('official.zip', 'actions/artifacts/15924234135/zip')]:
        args = ['gh', 'api', 'repos/ubugeeei-prod/vize/' + endpoint]
        with (directory / name).open('xb') as so, (directory / (name + '.stderr')).open('xb') as se:
            child = subprocess.run(args, stdout=so, stderr=se)
        write(directory / (name + '.command.json'), {'argv': args, 'status': child.returncode,
            'stdoutSha256': file_hash(directory / name), 'stderrSha256': file_hash(directory / (name + '.stderr'))})
        need(child.returncode == 0, 'reference API/archive retrieval failed ' + name)
    write(directory / 'reference.json', reference(directory))


def stage_driver(destination):
    """Before source checkout: move the sparse driver's reviewed physical files."""
    checkout = Path.cwd()
    head = git(checkout, 'rev-parse', 'HEAD').decode().strip()
    need(head == os.environ['GITHUB_SHA'], 'workflow checkout differs from triggering driver')
    need(not git(checkout, 'status', '--porcelain', '--untracked-files=all').strip(), 'dirty driver checkout')
    own = unique_json((checkout / DRIVER_REL / 'own.json').read_bytes())
    need(set(own) == set(DRIVER_FILES) - {str(DRIVER_REL / 'own.json')}, 'driver file census')
    destination = Path(destination)
    need(not destination.exists(), 'driver destination exists')
    destination.mkdir()
    receipt = {'head': head, 'tree': git(checkout, 'rev-parse', 'HEAD^{tree}').decode().strip(),
               'workflow': os.environ['GITHUB_WORKFLOW_REF'], 'files': {}}
    need(receipt['workflow'].startswith('ubugeeei-prod/vize/' + WORKFLOW + '@'), 'foreign workflow')
    for relative in DRIVER_FILES:
        physical = checkout / relative
        blob = git(checkout, 'show', f'{head}:{relative}')
        need(physical.read_bytes() == blob, 'driver Git byte mismatch ' + relative)
        if relative in own:
            need(file_hash(physical) == own[relative], 'unsealed driver ' + relative)
        target = destination / Path(relative).name
        need(not target.exists(), 'duplicate flattened driver filename')
        shutil.move(physical, target)
        receipt['files'][relative] = {'sha256': digest(blob),
            'gitBlob': git(checkout, 'rev-parse', f'{head}:{relative}').decode().strip()}
    write(destination / 'driver-stage.json', receipt)


def source_paths(root, entries):
    """Capture collector/imports, all bench/fixture bytes and selected stage owners.

    The complete immutable tree listing plus full tracked cleanliness binds the
    remaining source. Snapshots are diagnostic custody, not a substitute tree.
    """
    files = set(git(root, 'ls-files', '-z').decode().rstrip('\0').split('\0'))
    selected = set()
    fixed = ['Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', 'package.json',
             'pnpm-lock.yaml', '.github/workflows/level-instruction-counts.yml',
             'tools/support/compat/davinci/toml-lite.ts', CAPS, FORMATTER_CAPS,
             'docs/davinci/plan/budgets.toml', 'docs/davinci/plan/formatter-budgets.toml']
    selected.update(p for p in fixed if p in files)
    # Preserve the complete real PR source delta for later caller/feature-graph
    # diagnosis, including files that are absent on this immutable main side.
    changed = set(git(root, 'diff', '--name-only', MAIN, CANDIDATE).decode().splitlines())
    selected.update(changed & files)
    prefixes = ['.cargo/', '.github/scripts/workflows/level-instruction-counts/',
        '.github/actions/setup-wild-http-recovery/', 'tools/benchmarks/crates/davinci_harness/',
        'davinci/vize_l1_to_l2/src/', 'davinci/vize_l0/src/',
        'davinci/vize_l2/src/', 'davinci/vize_l4/src/']
    for p in files:
        if p.startswith(tuple(prefixes)) or (p.startswith('tools/benchmarks/scripts/') and
                ('instruction' in Path(p).name or Path(p).name == 'measurement-toolchain.ts')):
            selected.add(p)
    for entry in entries:
        source = Path(entry['source']).relative_to(root)
        package = source.parent.parent
        selected.add(str(package / 'Cargo.toml'))
        if str(package / 'build.rs') in files:
            selected.add(str(package / 'build.rs'))
        selected.update(p for p in files if p.startswith(str(package / 'benches') + '/'))
    # Includes may point outside a benches directory (e.g. complexity input).
    queue = list(selected)
    while queue:
        p = queue.pop()
        if not p.endswith('.rs'):
            continue
        for include in re.findall(r'include_(?:str|bytes)!\(\s*"([^"]+)"\s*\)', (root / p).read_text()):
            inc = str((root / p).parent.joinpath(include).resolve().relative_to(root))
            need(inc in files, 'untracked include ' + inc)
            if inc not in selected:
                selected.add(inc)
                queue.append(inc)
    for budget in [CAPS, FORMATTER_CAPS]:
        for row in tomllib.loads((root / budget).read_text())['instruction'].values():
            p = row['fixture'].removeprefix('fixture:')
            if p in files:
                selected.add(p)
    need(selected <= files, 'source snapshot missing')
    return sorted(selected)


def snapshot(root, source, tree, paths, out, phase):
    need(git(root, 'rev-parse', 'HEAD').decode().strip() == source, 'source HEAD changed')
    need(git(root, 'rev-parse', 'HEAD^{tree}').decode().strip() == tree, 'source tree changed')
    need(not git(root, 'status', '--porcelain', '--untracked-files=all').strip(), 'source is not clean')
    listing = git(root, 'ls-tree', '-r', '--full-tree', source)
    (out / (phase + '-git-tree.txt')).write_bytes(listing)
    result = {'head': source, 'tree': tree, 'treeListingSha256': digest(listing), 'files': {}}
    for relative in paths:
        blob = git(root, 'show', f'{source}:{relative}')
        need((root / relative).read_bytes() == blob, 'source bytes changed ' + relative)
        saved = out / 'sources' / relative
        if phase == 'before':
            saved.parent.mkdir(parents=True, exist_ok=True)
            saved.write_bytes(blob)
        else:
            need(saved.read_bytes() == blob, 'saved source snapshot changed ' + relative)
        result['files'][relative] = {'sha256': digest(blob),
            'gitBlob': git(root, 'rev-parse', f'{source}:{relative}').decode().strip()}
    write(out / (phase + '-source.json'), result)
    return result


def guard_absences(root, source, paths):
    files = set(git(root, 'ls-tree', '-r', '--name-only', source).decode().splitlines())
    for relative in paths:
        need(relative not in files and not (root / relative).exists() and not (root / relative).is_symlink(),
             'expected source absence changed ' + relative)
    return {'absent': paths}


def driver_guard(driver):
    receipt = unique_json((driver / 'driver-stage.json').read_bytes())
    need(receipt['head'] == os.environ['GITHUB_SHA'], 'driver head changed')
    need(set(receipt['files']) == set(DRIVER_FILES), 'driver receipt file census')
    own = unique_json((driver / 'own.json').read_bytes())
    need(set(own) == set(DRIVER_FILES) - {str(DRIVER_REL / 'own.json')}, 'driver hash file census')
    for relative, binding in receipt['files'].items():
        need(file_hash(driver / Path(relative).name) == binding['sha256'], 'driver bytes changed ' + relative)
        if relative in own:
            need(own[relative] == binding['sha256'], 'driver own/receipt mismatch ' + relative)
    return receipt


def clean_environment(env):
    forbidden = []
    for key in env:
        if key.startswith(('CARGO_PROFILE_', 'CARGO_BUILD_', 'CARGO_TARGET_', 'CARGO_ENCODED_')) or key in {
                'RUSTFLAGS', 'RUSTDOCFLAGS', 'RUSTC', 'RUSTDOC', 'RUSTC_WRAPPER',
                'RUSTC_WORKSPACE_WRAPPER', 'CARGO_TERM_VERBOSE', 'CARGO_TERM_QUIET', 'CARGO_INCREMENTAL',
                'VIZE_INSTRUCTION_REBUILD', 'VIZE_RUSTC_FRONTEND_JOBS'}:
            forbidden.append(key)
        # cc-rs supports VAR, HOST_VAR/TARGET_VAR and VAR_<target> forms.
        native = re.sub(r'^(HOST_|TARGET_)', '', key)
        if re.match(r'^(CC|CXX|CFLAGS|CXXFLAGS|CPPFLAGS|LDFLAGS|AR|ARFLAGS|RANLIB|LD)(_|$)', native) or key in {
                'CRATE_CC_NO_DEFAULTS', 'CCC_OVERRIDE_OPTIONS', 'COMPILER_PATH', 'LIBRARY_PATH',
                'CPATH', 'C_INCLUDE_PATH', 'CPLUS_INCLUDE_PATH', 'SDKROOT', 'ZERO_AR_DATE'}:
            forbidden.append(key)
    need(not forbidden, 'unexpected Cargo/compiler override ' + ','.join(sorted(forbidden)))
    need(env.get('SOURCE_DATE_EPOCH', EPOCH) == EPOCH, 'wrong build clock')
    need(env.get('RUSTUP_TOOLCHAIN') == '1.100.0', 'wrong toolchain override')
    need(env.get('CARGO_HOME', str(Path.home() / '.cargo')) == str(Path.home() / '.cargo'), 'foreign CARGO_HOME')


def elf_guard(path):
    with Path(path).open('rb') as f:
        header = f.read(64)
    need(header[:7] == b'\x7fELF\x02\x01\x01', 'not ELF64 little endian')
    need(struct.unpack_from('<H', header, 18)[0] == 62, 'not x86_64')
    need(struct.unpack_from('<H', header, 16)[0] in [2, 3], 'not executable ELF')


def compiler_line(stderr, entry, artifact, compiler=None):
    text = re.sub(r'\x1b\[[0-?]*[ -/]*[@-~]', '', stderr.decode())
    name = entry['bench'].replace('-', '_')
    rows = [line for line in text.splitlines() if 'Running `' in line and
            '--crate-name ' + name + ' ' in line and
            str(Path(entry['source']).relative_to(ROOT)) in line]
    need(len(rows) == 1, 'missing/duplicate actual selected rustc command')
    args = shlex.split(rows[0].split('Running `', 1)[1].removesuffix('`'))
    # Cargo -v (not -vv) emits the direct compiler without a shell/env wrapper.
    need(Path(args[0]).name == 'rustc', 'compiler wrapper/foreign executable')
    if compiler is not None:
        need(args[0] == compiler, 'Cargo used a different physical rustc')
    need('--edition=2024' in args and '--test' not in args, 'bench target ABI/edition')
    codegen, cfg = {}, []
    it = iter(args[1:])
    for arg in it:
        if arg == '-C' or arg.startswith('-C'):
            value = next(it) if arg == '-C' else arg[2:]
            key, value = value.split('=', 1)
            need(key not in codegen, 'duplicate codegen option')
            codegen[key] = value
        elif arg == '--cfg':
            cfg.append(next(it))
    for key, value in {'opt-level': '3', 'lto': 'thin', 'codegen-units': '16',
                       'target-cpu': 'x86-64', 'linker': 'clang', 'strip': 'debuginfo'}.items():
        need(codegen.get(key) == value, 'actual compiler option changed ' + key)
    # Rust100 -O3 defaults disable debug assertions; overflow checks inherit
    # them. Preserve explicit false spellings or absence, never an enabled bit.
    disabled = {'off', 'no', 'false', '0'}
    for key in ['debug-assertions', 'overflow-checks']:
        need(key not in codegen or codegen[key] in disabled, 'actual compiler option enabled ' + key)
    need(codegen.get('debuginfo', '0') in {'0', 'none'}, 'actual debug info enabled')
    need(codegen.get('panic', 'unwind') == 'unwind', 'actual panic ABI changed')
    # The original collector supplies RUSTFLAGS. Cargo selects it instead of
    # target.*.rustflags, so the global Wild --ld-path is not appended to this
    # bench invocation. The target linker=clang remains selected separately.
    need('link-arg' not in codegen and 'link-args' not in codegen, 'unexpected effective linker args')
    allowed = {'opt-level', 'lto', 'codegen-units', 'target-cpu', 'linker', 'strip',
               'debug-assertions', 'overflow-checks', 'debuginfo', 'panic',
               'metadata', 'extra-filename', 'embed-bitcode'}
    need(set(codegen) <= allowed, 'unrecognized actual codegen flags ' + str(set(codegen) - allowed))
    actual_features = sorted(x[len('feature="'):-1] for x in cfg if x.startswith('feature="') and x.endswith('"'))
    need(actual_features == sorted(artifact['features']), 'Cargo JSON/rustc feature mismatch')
    return rows[0]


def validate_artifact(row, entry, metadata, target):
    packages = [p for p in metadata['packages'] if p['name'] == entry['pkg']]
    need(len(packages) == 1, 'metadata package ambiguity')
    package = packages[0]
    need(package['source'] is None and metadata['workspace_members'].count(package['id']) == 1,
         'not a local workspace package')
    manifest = Path(entry['source']).parent.parent / 'Cargo.toml'
    need(package['manifest_path'] == str(manifest) and
         package['id'].startswith('path+file://' + str(manifest.parent) + '#'),
         'metadata package source/manifest path mismatch')
    need(row['package_id'] == package['id'] and row['manifest_path'] == package['manifest_path'],
         'foreign Cargo package')
    targets = [t for t in package['targets'] if t['name'] == entry['bench'] and t['kind'] == ['bench']]
    need(len(targets) == 1 and row['target'] == targets[0], 'Cargo target mismatch')
    need(row['target']['src_path'] == entry['source'] and row['target']['crate_types'] == ['bin'] and
         row['target']['edition'] == '2024', 'foreign bench source/kind/edition')
    profile = row['profile']
    need(set(profile) == {'opt_level', 'debuginfo', 'debug_assertions', 'overflow_checks', 'test'}, 'profile fields')
    need(profile['opt_level'] == '3' and profile['debuginfo'] == 0 and
         profile['debug_assertions'] is False and profile['overflow_checks'] is False and
         isinstance(profile['test'], bool), 'unexpected ci-opt profile')
    # Cargo's test bit is retained verbatim; the harness=false source target and
    # actual rustc absence of --test establish the physical executable kind.
    need(row['fresh'] is False, 'stale benchmark executable')
    need(row['features'] == sorted(set(row['features'])) and
         set(row['features']) <= set(package['features']), 'unknown/duplicate feature')
    executable = Path(row['executable'])
    resolved = executable.resolve(strict=True)
    need(executable.is_absolute() and executable.is_relative_to(target / 'ci-opt') and
         resolved.is_relative_to(target / 'ci-opt'), 'foreign executable path/target')
    need(re.fullmatch(re.escape(entry['bench'].replace('-', '_')) + r'-[0-9a-f]+', executable.name) is not None,
         'unexpected Cargo physical executable name')
    need(str(executable) in row['filenames'], 'executable absent from filenames')
    elf_guard(executable)
    return executable


def retain_artifacts(context, kind, stdout, stderr, require_success=True):
    """Production early-copy path, called inside Cargo tap before stdout return."""
    rows = [unique_json(line) for line in stdout.splitlines() if line.strip()]
    finishes = [r for r in rows if r.get('reason') == 'build-finished']
    if require_success:
        need(len(finishes) == 1 and finishes[0]['success'] is True, 'missing successful Cargo finish')
    entries = context['inventory']['suites' if kind == 'stage' else 'formatter']
    target = Path(context['target'])
    result = []
    selected_binding = None
    # Retain the physically owned selected image before another package's JSON
    # or compiler-log guard can fail. It remains explicitly unverified until
    # all artifact, source, profile, flags and feature checks below pass.
    if kind == 'stage':
        selected = entries[10]
        raw = [r for r in rows if r.get('reason') == 'compiler-artifact' and
               r.get('target', {}).get('src_path') == selected['source'] and r.get('executable')]
        if raw:
            need(len(raw) == 1, 'duplicate selected stage Cargo artifact')
            path = Path(raw[0]['executable'])
            need(path.is_absolute() and path.is_relative_to(target / 'ci-opt') and
                 path.resolve(strict=True).is_relative_to(target / 'ci-opt'), 'foreign selected image')
            elf_guard(path)
            saved = Path(context['evidence']) / 'selected-stage.elf'
            need(not saved.exists(), 'selected image retention attempted twice')
            shutil.copyfile(path, saved)
            selected_binding = {'pkg': selected['pkg'], 'bench': selected['bench'], 'artifact': raw[0],
                'physicalSha256': file_hash(path), 'physicalPath': str(path.resolve(strict=True)),
                'savedImage': saved.name, 'artifactVerified': False}
            need(file_hash(saved) == selected_binding['physicalSha256'], 'early physical copy mismatch')
            write(Path(context['evidence']) / 'selected-image.json', selected_binding)
    for entry in entries:
        matches = [r for r in rows if r.get('reason') == 'compiler-artifact' and
                   r.get('target', {}).get('src_path') == entry['source'] and r.get('executable')]
        if not require_success and not matches:
            continue
        need(len(matches) == 1, 'missing/duplicate Cargo artifact ' + entry['pkg'] + '/' + entry['bench'])
        row = matches[0]
        executable = validate_artifact(row, entry, context['metadata'], target)
        command = compiler_line(stderr, entry, row, context['rustc']) if require_success else None
        binding = {'pkg': entry['pkg'], 'bench': entry['bench'], 'artifact': row,
                   'physicalSha256': file_hash(executable), 'physicalPath': str(executable.resolve(strict=True)),
                   'compilerCommand': command}
        if entry['pkg'] == 'vize_l1_to_l2':
            need(selected_binding is not None and selected_binding['physicalSha256'] == binding['physicalSha256'],
                 'selected image missing or changed during artifact checks')
            binding['savedImage'] = selected_binding['savedImage']
            binding['artifactVerified'] = True
            binding['oldOfficialImageMatch'] = binding['physicalSha256'] == OLD_ELF
            # A mismatch is an authoritative first build result, never retried.
            write(Path(context['evidence']) / 'selected-image.json', binding)
        result.append(binding)
    return result


def finish(report, campaign_error, after_checks):
    """Always preserve original failure and every independent final guard error."""
    report['primaryFailure'] = campaign_error
    errors = []
    for name, check in after_checks:
        try:
            report.setdefault('afterReceipts', {})[name] = check()
        except BaseException as exc:
            errors.append({'guard': name, 'error': f'{type(exc).__name__}: {exc}'})
    report['custodyFailures'] = errors
    report['afterStatus'] = 'custody-failed' if errors else ('complete' if report['campaignComplete'] else 'incomplete')
    report['finalCustodyVerified'] = campaign_error is None and report['campaignComplete'] and not errors
    report['performanceQualified'] = False
    return report


def campaign(mode, evidence):
    driver = Path(__file__).resolve().parent
    root = Path.cwd()
    out = Path(evidence)
    need(not out.exists(), 'evidence output exists')
    out.mkdir(parents=True)
    source, tree = (MAIN, MAIN_TREE) if mode == 'main' else (CANDIDATE, CANDIDATE_TREE)
    report = {'mode': mode, 'source': source, 'tree': tree, 'campaignComplete': False,
              'finalCustodyVerified': False, 'performanceQualified': False,
              'oldPcAttributionAllowed': False,
              'oldPcAttributionScope': 'matched selected ELF symbols/relocations only; no old dynamic-libc image or runtime operand reconstruction',
              'candidateNativeExecutions': 0, 'gateFailures': [], 'commands': [],
              'oldArtifact': {'run': 47501452356, 'artifact': 15924234135, 'sha256': OLD_ZIP,
                              'selectedElf': OLD_ELF}, 'limits': [
                  'main-only104 plus formatter evidence; no PR/latency/NoMap/SFC qualification',
                  'candidate image-only; old8961 PCs bound only on exact whole ELF identity',
                  'prior runtime physical libc/Valgrind images unavailable; exact package recipe is guarded']}
    error, paths, before, context = None, [], None, None
    original_env = dict(os.environ)
    original_path = original_env['PATH']
    target = root / 'target'

    def command(label, argv, env=None, allow_failure=False):
        if mode == 'candidate-image':
            need(label in {'inventory', 'node-version', 'rustc-version', 'cargo-version', 'valgrind-version',
                'runtime-packages', 'kernel', 'rust-sysroot', 'metadata',
                'formatter-image-build', 'stage-image-build'}, 'candidate native/counter command refused')
        need(label not in [r['label'] for r in report['commands']], 'duplicate raw command')
        prefix = out / 'raw' / label
        prefix.parent.mkdir(exist_ok=True)
        with Path(str(prefix) + '.stdout').open('xb') as so, Path(str(prefix) + '.stderr').open('xb') as se:
            child = subprocess.run(argv, cwd=root, env=env or original_env, stdout=so, stderr=se)
        receipt = {'label': label, 'argv': argv, 'cwd': str(root), 'status': child.returncode,
            'stdoutSha256': file_hash(str(prefix) + '.stdout'), 'stderrSha256': file_hash(str(prefix) + '.stderr')}
        write(str(prefix) + '.command.json', receipt)
        report['commands'].append(receipt)
        if child.returncode and not allow_failure:
            raise RuntimeError(f'{label} failed {child.returncode}; raw retained')
        return Path(str(prefix) + '.stdout').read_bytes(), child.returncode

    def check_images():
        selected = unique_json((out / 'selected-image.json').read_bytes())
        need(selected['artifactVerified'] is True, 'selected image artifact not verified')
        saved = out / selected['savedImage']
        need(file_hash(saved) == selected['physicalSha256'], 'saved selected ELF changed')
        need(file_hash(selected['artifact']['executable']) == selected['physicalSha256'], 'producer image changed')
        need(str(Path(selected['artifact']['executable']).resolve(strict=True)) == selected['physicalPath'], 'producer physical target changed')
        if mode == 'main':
            probe = Path(os.environ['RUNNER_TEMP']) / 'instruction-probes/probe-10'
            need(probe.is_symlink() and str(probe.resolve(strict=True)) == selected['physicalPath'],
                 'original probe-10 no longer resolves selected Cargo executable')
            catalog = unique_json((Path(os.environ['RUNNER_TEMP']) / 'instruction-counts/binaries.json').read_bytes())
            need(len(catalog) == 13 and [(r['pkg'], r['bench']) for r in catalog] ==
                 [tuple(s) for s in EXPECTED_SUITES], 'collector catalog/order changed')
            need(catalog[10]['sha256'] == selected['physicalSha256'] and catalog[10]['fresh'] is False,
                 'collector pre-window hash differs from retained image')
            taps = [unique_json(p.read_bytes()) for p in sorted((out / 'cargo').glob('*.command.json'))]
            builds = [r for r in taps if r.get('buildKind') == 'stage']
            need(len(builds) == 1, 'missing/duplicate all13 stage build')
            need(catalog == [{'pkg': r['pkg'], 'bench': r['bench'], 'fresh': r['artifact']['fresh'],
                'sha256': r['physicalSha256']} for r in builds[0]['artifacts']], 'all13 pre-window catalog/image mismatch')
        return {'sha256': file_hash(saved), 'physical': selected['artifact']['executable'],
                'oldOfficialImageMatch': selected['physicalSha256'] == OLD_ELF}

    def check_tap():
        need(context is not None, 'Cargo tap was not initialized')
        expected = [context['inventory']['formatterArgv'], context['inventory']['stageArgv']]
        receipts = [unique_json(p.read_bytes()) for p in sorted((out / 'cargo').glob('*.command.json'))]
        builds = [r for r in receipts if r.get('buildKind')]
        need([r['collectorArgv'][1:] for r in builds] == expected, 'original build order/argv changed')
        need(all(r['copyBeforeStdoutForwarded'] and r['custodyError'] is None and r['status'] == 0 for r in builds),
             'Cargo build/early custody incomplete')
        for i, row in enumerate(receipts):
            for suffix in ['stdout', 'stderr']:
                need(file_hash(out / 'cargo' / f'{i:03d}.{suffix}') == row[suffix + 'Sha256'], 'tap raw changed')
            for artifact in row.get('artifacts', []):
                need(file_hash(artifact['artifact']['executable']) == artifact['physicalSha256'],
                     'Cargo-produced physical bench changed')
                need(str(Path(artifact['artifact']['executable']).resolve(strict=True)) == artifact['physicalPath'],
                     'Cargo-produced physical path changed')
        return {'cargoCommands': len(receipts), 'successfulBuilds': 2, 'source': source}

    try:
        report['context'] = official_context(mode)
        need(root.resolve() == ROOT and str(root) == str(ROOT), 'workspace differs from original physical path')
        need(os.environ['RUNNER_TEMP'] == '/home/runner/_work/_temp', 'original fixed probe parent changed')
        need(os.environ.get('GITHUB_ACTIONS') == 'true' and os.environ.get('RUNNER_OS') == 'Linux' and
             os.environ.get('RUNNER_ARCH') == 'X64', 'not original runner class')
        need(os.environ.get('GITHUB_RUN_ATTEMPT') == '1', 'only the first approved campaign is authorized')
        clean_environment(original_env)
        need('GH_TOKEN' not in original_env and 'GITHUB_TOKEN' not in original_env, 'archive token leaked into build environment')
        report['reference'] = reference(out.parent / 'reference')
        report['driver'] = driver_guard(driver)
        shutil.copytree(driver, out / 'driver')
        need(not target.exists() or (target.is_dir() and not any(target.iterdir())), 'target was not asserted empty')
        report['targetBefore'] = {'path': str(target), 'empty': True, 'existed': target.exists(),
            'scope': 'fresh job, formatter then all13; no target cache restore'}
        target.mkdir(exist_ok=True)
        need(git(root, 'show', '-s', '--format=%P', CANDIDATE).decode().strip().split() == [MAIN, PR_SOURCE],
             'candidate owning merge ancestry changed')
        raw, _ = command('inventory', ['node', str(driver / 'inventory.mjs'), str(root)])
        inventory = unique_json(raw)
        protocol = unique_json((driver / 'protocol.json').read_bytes())
        need([[r['pkg'], r['bench']] for r in inventory['suites']] == EXPECTED_SUITES and
             [[r['pkg'], r['bench']] for r in inventory['formatter']] == [['vize_glyph', 'formatter_instructions']],
             'source suite identities/order changed')
        need(all(r['sourceExists'] for r in inventory['suites'] + inventory['formatter']), 'bench missing')
        need(inventory['sourceDateEpoch'] == EPOCH, 'source clock changed')
        paths = source_paths(root, inventory['suites'] + inventory['formatter'])
        expected_source = protocol['sources'][mode]
        need(paths == list(expected_source), 'pinned source snapshot path census changed')
        report['beforeAbsences'] = guard_absences(root, source, protocol['absences'][mode])
        for relative, binding in expected_source.items():
            need(file_hash(root / relative) == binding['sha256'] and
                 git(root, 'rev-parse', f'{source}:{relative}').decode().strip() == binding['gitBlob'],
                 'pinned source snapshot mismatch ' + relative)
        for path, count in [(CAPS, 104), (FORMATTER_CAPS, 4)]:
            need(len(tomllib.loads((root / path).read_text())['instruction']) == count, 'original instruction inventory changed')
        before = snapshot(root, source, tree, paths, out, 'before')
        report['beforeSource'] = before
        for label, argv, expected in [
            ('node-version', ['node', '--version'], 'v24.14.0'),
            ('rustc-version', ['rustc', '+1.100.0', '-Vv'], None),
            ('cargo-version', ['cargo', '+1.100.0', '-Vv'], None),
            ('valgrind-version', ['valgrind', '--version'], 'valgrind-3.22.0'),
            ('runtime-packages', ['dpkg-query', '-W', 'valgrind', 'libc6'], PACKAGES),
            ('kernel', ['uname', '-a'], None)]:
            stdout, _ = command(label, argv)
            if expected:
                need(stdout.decode().strip() == expected, 'original tool/runtime version changed ' + label)
            if label == 'rustc-version':
                need('release: 1.100.0\n' in stdout.decode() and 'commit-hash: 0ef1bc386' in stdout.decode(), 'rustc identity')
            if label == 'cargo-version':
                need('release: 1.100.0\n' in stdout.decode(), 'Cargo identity')
        configs = {}
        for p in [Path.home() / '.cargo/config.toml', root / '.cargo/config.toml']:
            need(p.is_file(), 'Cargo configuration missing ' + str(p))
            configs[str(p)] = p.read_text()
        home = tomllib.loads(configs[str(Path.home() / '.cargo/config.toml')])
        target_config = {'linker': 'clang',
            'rustflags': ['-Clink-arg=--ld-path=/home/runner/_work/_temp/wild-install/wild']}
        need(home == {'target': {f'x86_64-unknown-linux-{libc}': target_config for libc in ['gnu', 'musl']}},
             'original global Cargo/Wild config changed')
        for parent in [root, *root.parents, Path.home()]:
            need(not (parent / '.cargo/config').exists(), 'unrecorded Cargo legacy config')
            if parent not in [root, Path.home()]:
                need(not (parent / '.cargo/config.toml').exists(), 'unrecorded ancestor Cargo config')
        # Save only the validated known configuration, never arbitrary user
        # registry credentials from an unexpected global Cargo section.
        write(out / 'cargo-configs.json', configs)
        # Preserve actual tools/runtime images by hash (not another measurement).
        tools = {name: str(Path(shutil.which(name)).resolve(strict=True)) for name in
                 ['cargo', 'rustc', 'node', 'clang', 'valgrind', 'ld', 'python3',
                  'cc', 'c++', 'gcc', 'g++', 'ar', 'ranlib', 'as']}
        runtime = ['/usr/lib/x86_64-linux-gnu/libc.so.6', '/lib64/ld-linux-x86-64.so.2',
                   '/usr/libexec/valgrind/callgrind-amd64-linux',
                   '/usr/include/valgrind/valgrind.h', '/usr/include/valgrind/callgrind.h',
                   '/home/runner/_work/_temp/wild-install/wild']
        report['toolImages'] = {p: file_hash(p) for p in sorted(set(tools.values()) | set(runtime))}
        report['toolPaths'] = tools
        report['buildOverrideEnvironment'] = {key: original_env[key] for key in [
            'CARGO_TERM_COLOR', 'CARGO_HOME', 'RUSTUP_HOME', 'RUSTUP_TOOLCHAIN', 'SOURCE_DATE_EPOCH']
            if key in original_env}
        sysroot, _ = command('rust-sysroot', ['rustc', '+1.100.0', '--print', 'sysroot'])
        actual_rust = Path(sysroot.decode().strip()) / 'bin'
        for name in ['rustc', 'cargo']:
            p = str(actual_rust / name)
            report['toolImages'][p] = file_hash(p)
        stdout, _ = command('metadata', ['cargo', '+1.100.0', 'metadata', '--locked', '--no-deps', '--format-version', '1'])
        metadata = unique_json(stdout)
        need(metadata['workspace_root'] == str(root) and metadata['target_directory'] == str(target), 'foreign metadata root/target')
        need(not any(target.iterdir()), 'metadata populated target before first build')
        stage_target = driver / 'tap'
        need(not stage_target.exists(), 'tap directory reused')
        stage_target.mkdir()
        # Executable file has the exact unqualified name the original collector calls.
        (stage_target / 'cargo').symlink_to(driver / 'cargo_tap.py')
        (driver / 'cargo_tap.py').chmod(0o755)
        context = {'root': str(root), 'target': str(target), 'source': source,
            'output': str(out / 'cargo'), 'evidence': str(out), 'realCargo': shutil.which('cargo'),
            'rustc': str(actual_rust / 'rustc'),
            'originalPath': original_path, 'metadata': metadata, 'inventory': inventory,
            'allowedArgv': [inventory['formatterArgv'], inventory['stageArgv']] + ([
                ['test', '--locked', '-p', 'davinci_harness', '--lib'],
                ['test', '--locked', '-p', 'davinci_harness', '--lib', '--features', 'instruction-counts']]
                if mode == 'main' else [])}
        write(driver / 'tap-context.json', context)
        write(out / 'tap-context.json', context)
        env = {**original_env, 'PATH': str(stage_target) + ':' + original_path, 'CARGO_TERM_VERBOSE': 'true'}
        report['tapBuildEnvironment'] = {'PATH': str(stage_target) + ':' + original_path,
            'realCargoChildPATH': original_path, 'CARGO_TERM_VERBOSE': 'true',
            'scope': 'Cargo stderr logging only; measured guest environment remains source fixed literal'}
        if mode == 'main':
            command('parser-tests', ['node', '--test', 'tests/tooling/level-instruction-counts.test.mjs',
                'tests/tooling/formatter-instruction-counts.test.ts'], env)
            command('harness-tests', ['bash', '-e', '.github/scripts/workflows/level-instruction-counts/test-default-harness-and-client-request-windows.sh'], env)
            temp = Path(os.environ['RUNNER_TEMP'])
            for p in ['formatter-instruction-counts', 'instruction-counts', 'formatter-instruction-probes', 'instruction-probes']:
                need(not (temp / p).exists(), 'old output/probe path ' + p)
            command('formatter-collect', ['node', STAGE, '--formatter', '--collect', '--out', str(temp / 'formatter-instruction-counts')], env)
            command('stage-collect', ['node', STAGE, '--collect', '--out', str(temp / 'instruction-counts')], env)
            # The immutable parent is the base ratchet. Original scripts and
            # budgets remain unchanged; no latest-main fallback is permitted.
            base_budgets = {}
            for kind, budget in [('stage', CAPS), ('formatter', FORMATTER_CAPS)]:
                flags = ['--formatter'] if kind == 'formatter' else []
                base = out / (kind + '-base-budgets.toml')
                base.write_bytes(git(root, 'show', f'{MAIN}:{budget}'))
                command(kind + '-verify-budgets', ['node', STAGE, *flags, '--verify-budgets', '--base-budgets', str(base)], env)
                base_budgets[kind] = base
            for kind in ['stage', 'formatter']:
                flags = ['--formatter'] if kind == 'formatter' else []
                folder = 'formatter-instruction-counts' if kind == 'formatter' else 'instruction-counts'
                _, code = command(kind + '-check', ['node', STAGE, *flags, '--check', '--measurement',
                    str(temp / folder / 'measurement.json'), '--base-budgets', str(base_budgets[kind])], env, allow_failure=True)
                if code:
                    report['gateFailures'].append({'gate': kind + '-original-ceilings-and-ratchet', 'status': code})
            # Copy complete raw corpus after collection, including every failure.
            for folder in ['formatter-instruction-counts', 'instruction-counts']:
                shutil.copytree(temp / folder, out / folder)
            report['nativeScope'] = {'formatter': {'suites': 1, 'processes': 3, 'identities': 4},
                                    'stages': {'suites': 13, 'processes': 39, 'identities': 104},
                                    'collector': 'unmodified', 'earlierL1Probes': 4}
        else:
            # IMAGE ONLY: never invoke Valgrind, a bench executable, --list,
            # Criterion, or any benchmark identity/counter path.
            build_env = {**env, 'RUSTFLAGS': '-C target-cpu=x86-64', 'SOURCE_DATE_EPOCH': EPOCH}
            command('formatter-image-build', ['cargo', *inventory['formatterArgv']], build_env)
            command('stage-image-build', ['cargo', *inventory['stageArgv']], build_env)
            selected = unique_json((out / 'selected-image.json').read_bytes())
            if selected['physicalSha256'] != OLD_ELF:
                report['gateFailures'].append({'gate': 'exact-old-official-image', 'expected': OLD_ELF,
                    'actual': selected['physicalSha256'], 'oldPcAttributionAllowed': False})
            report['nativeScope'] = {'benchmarkProcesses': 0, 'valgrindMeasurementProcesses': 0, 'counterCalls': 0,
                                    'toolVersionInvocations': ['valgrind --version'],
                                    'cargoBuilds': ['formatter-no-run', 'all13-no-run']}
        report['campaignComplete'] = True
    except BaseException as exc:
        error = f'{type(exc).__name__}: {exc}'
        (out / 'primary-failure.txt').write_text(traceback.format_exc())
    finally:
        checks = [('driver', lambda: driver_guard(driver))]
        if before is not None:
            checks.append(('source', lambda: snapshot(root, source, tree, paths, out, 'after')))
            checks.append(('absences', lambda: guard_absences(root, source, protocol['absences'][mode])))
        else:
            checks.append(('source', lambda: snapshot(root, source, tree, paths, out, 'after-incomplete')))
        def retain_partial_outputs():
            # A copy failure must not prevent the remaining final guards.
            copied = []
            for folder in ['formatter-instruction-counts', 'instruction-counts']:
                source_out = Path(os.environ.get('RUNNER_TEMP', '/nonexistent')) / folder
                if source_out.exists() and not (out / folder).exists():
                    shutil.copytree(source_out, out / folder)
                copied.append({'name': folder, 'exists': source_out.exists()})
            return copied
        checks.append(('raw-output-retention', retain_partial_outputs))
        checks.append(('selected-image', check_images))
        checks.append(('cargo-tap', check_tap))
        checks.append(('reference', lambda: need(reference(out.parent / 'reference') == report.get('reference'),
                                                'old official reference changed')))
        def check_context():
            need(context is not None and unique_json((driver / 'tap-context.json').read_bytes()) == context,
                 'tap context missing/changed')
            need(unique_json((out / 'tap-context.json').read_bytes()) == context, 'saved tap context changed')
            need((driver / 'tap/cargo').is_symlink() and
                 (driver / 'tap/cargo').resolve(strict=True) == driver / 'cargo_tap.py', 'Cargo tap link changed')
            configs = unique_json((out / 'cargo-configs.json').read_bytes())
            need(all(Path(p).read_text() == value for p, value in configs.items()), 'Cargo config changed')
            return {'contextVerified': True, 'configsVerified': True}
        checks.append(('build-context', check_context))
        if 'toolImages' in report:
            checks.append(('tools', lambda: need(all(file_hash(p) == h for p, h in report['toolImages'].items()), 'tool/runtime bytes changed')))
        finish(report, error, checks)
        report['oldPcAttributionAllowed'] = bool(mode == 'candidate-image' and report['finalCustodyVerified'] and
            not report['gateFailures'] and report['afterReceipts']['selected-image']['oldOfficialImageMatch'])
        write(out / 'report.json', report)
        census = {str(p.relative_to(out)): {'sha256': file_hash(p), 'bytes': p.stat().st_size}
                  for p in sorted(out.rglob('*')) if p.is_file() and p.name != 'files.json'}
        write(out / 'files.json', census)
    return 0 if report['finalCustodyVerified'] and not report['gateFailures'] else 1


def workflow_custody(phase, mode, directory, prior_status=None):
    """Source/driver after-check also runs if tool installation failed early."""
    directory = Path(directory)
    if phase == 'before':
        need(not directory.exists(), 'workflow evidence directory was reused')
    directory.mkdir(exist_ok=True)
    driver = Path(__file__).resolve().parent
    root = Path.cwd()
    source, tree = (MAIN, MAIN_TREE) if mode == 'main' else (CANDIDATE, CANDIDATE_TREE)
    result = {'phase': phase, 'mode': mode, 'source': source, 'tree': tree,
              'priorJobStatus': prior_status, 'finalCustodyVerified': False, 'performanceQualified': False,
              'errors': [], 'receipts': {}}
    try:
        result['context'] = official_context(mode)
    except BaseException as exc:
        result['errors'].append({'guard': 'official-context', 'error': f'{type(exc).__name__}: {exc}'})
    for name, check in [('driver', lambda: driver_guard(driver)),
            ('source', lambda: snapshot(root, source, tree, [], directory, 'workflow-' + phase))]:
        try:
            result['receipts'][name] = check()
        except BaseException as exc:
            result['errors'].append({'guard': name, 'error': f'{type(exc).__name__}: {exc}'})
    if phase == 'before':
        try:
            need(root.resolve() == ROOT and str(root) == str(ROOT), 'workspace path changed')
            target = root / 'target'
            need(not target.exists() or (target.is_dir() and not any(target.iterdir())), 'target already populated before setup')
            result['receipts']['target'] = {'path': str(target), 'emptyBeforeSetup': True, 'existed': target.exists()}
            shutil.copytree(driver, directory / 'staged-driver')
        except BaseException as exc:
            result['errors'].append({'guard': 'before-setup', 'error': f'{type(exc).__name__}: {exc}'})
    else:
        try:
            before = unique_json((directory / 'workflow-before.json').read_bytes())
            need(not before['errors'], 'initial workflow custody failed')
            need(result['receipts'] == {k: v for k, v in before['receipts'].items() if k in ['driver', 'source']},
                 'workflow before/after source or driver differs')
            report = unique_json((directory / 'evidence/report.json').read_bytes())
            verify_workflow_campaign(before, report, result['context'], prior_status)
            result['finalCustodyVerified'] = not result['errors']
        except BaseException as exc:
            result['errors'].append({'guard': 'campaign-completion', 'error': f'{type(exc).__name__}: {exc}'})
    result['status'] = 'custody-failed' if result['errors'] else ('setup-verified' if phase == 'before' else 'complete')
    write(directory / ('workflow-' + phase + '.json'), result)
    return 1 if result['errors'] else 0


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('mode', choices=['stage-driver', 'main', 'candidate-image', 'workflow-before', 'workflow-after', 'fetch-reference'])
    parser.add_argument('--destination')
    parser.add_argument('--evidence')
    parser.add_argument('--side', choices=['main', 'candidate-image'])
    parser.add_argument('--prior-status')
    args = parser.parse_args()
    if args.mode == 'stage-driver':
        stage_driver(args.destination)
    elif args.mode == 'fetch-reference':
        fetch_reference(args.evidence)
    elif args.mode.startswith('workflow-'):
        raise SystemExit(workflow_custody(args.mode.removeprefix('workflow-'), args.side,
            args.evidence, args.prior_status))
    else:
        raise SystemExit(campaign(args.mode, args.evidence))
