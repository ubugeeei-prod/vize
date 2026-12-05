"""First source-bound functional qualification. No timing/allocator/Ir windows."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
import sys
import struct
from urllib.parse import urlparse, unquote

SOURCE = '8a94b50758ec2780540678abfa8f2dfacc75f270'
PROFILE = 'ci-opt'
HERE = Path(__file__).resolve().parent
ORIGINAL = HERE.parent / 'options-original-program'
spec = importlib.util.spec_from_file_location('frozen_options_custody', ORIGINAL / 'observe.py')
custody = importlib.util.module_from_spec(spec)
spec.loader.exec_module(custody)
sha = custody.sha
atomic = custody.atomic_json
bridge_spec = importlib.util.spec_from_file_location('options_runtime_bridge', HERE / 'runtime_bridge.py')
bridge = importlib.util.module_from_spec(bridge_spec)
bridge_spec.loader.exec_module(bridge)


def exact_json(actual, expected):
    assert type(actual) is type(expected), 'JSON value type changed'
    if isinstance(actual, dict):
        assert actual.keys() == expected.keys(), 'JSON fields changed'
        for key in actual: exact_json(actual[key], expected[key])
    elif isinstance(actual, list):
        assert len(actual) == len(expected), 'JSON sequence length changed'
        for left, right in zip(actual, expected): exact_json(left, right)
    else:
        assert actual == expected, 'JSON value changed'


def inherited_overrides(environment):
    exact = {'RUSTC','RUSTC_WRAPPER','RUSTC_WORKSPACE_WRAPPER','RUSTFLAGS','CARGO_ENCODED_RUSTFLAGS','CARGO_TARGET_DIR','RUSTC_BOOTSTRAP','RUSTDOCFLAGS','NODE_OPTIONS'}
    return {key: value for key, value in environment.items() if (key.startswith(('CARGO_PROFILE_', 'CARGO_TARGET_', 'CARGO_BUILD_', 'INSTA_')) and key != 'CARGO_BUILD_JOBS') or key in exact}


def same_public(actual, expected):
    assert len(actual['rows']) == len(expected['rows']) == 180
    exact_json(actual, expected)


def same_native(actual, expected):
    rows = actual['rows']
    original = expected['rows']
    assert len(rows) == len(original) == 41
    assert len({row['id'] for row in rows}) == 41
    for row, before in zip(rows, original):
        assert set(row) == {'id', 'factsDebug'}
        assert row['factsDebug'] != 'None'
        assert row['id'] == before['id'] and row['factsDebug'] == before['factsDebug'], 'complete native-false facts changed'


def public_input_successor(here, source):
    receipt = json.loads((here / 'public-input-successor.json').read_text())
    original = (here / 'options_original_public_capture.rs').read_bytes()
    successor = (here / 'options_explicit_public_capture.rs').read_bytes()
    assert sha(original) == receipt['frozenOriginalSha256'] == '7b842f536c025c403596b1b8afe8e6d3232932ee52eb61c05d05e6d41272629d'
    assert sha(successor) == receipt['successorSha256'] == '148dac1ef1a2f745f058be493121e38aea716c561a0a72b0cd6a14fdc4dc6ad2'
    assert successor == (source / receipt['sourceTestHelper']).read_bytes()
    assert sha((here.parent / 'options-original-program' / 'previous.expected.json.txt').read_bytes()) == receipt['frozenExpected180Sha256']
    assert sha((here.parent / 'options-original-program' / 'cases.json.txt').read_bytes()) == receipt['frozenCasesSha256']
    return {key: receipt[key] for key in ['frozenOriginalFile','frozenOriginalSha256','successorFile','successorSha256','sourceTestHelper','sourceHelperSha256','successorEffectiveInput']}


def test_result(content, minimum=1, names=(), ignored=0):
    matches = re.findall(r'^test result: ok\. (\d+) passed; (\d+) failed; (\d+) ignored;', content, re.M)
    assert len(matches) == 1 and int(matches[0][0]) >= minimum
    assert matches[0][1:] == ('0', str(ignored)), 'failed/unexpected ignored functional tests'
    for name in names:
        assert re.search(r'^test ' + re.escape(name) + r' \.\.\. ok$', content, re.M), 'missing executed owning test'
    return int(matches[0][0])


def executable(rows, source, target, name, kind, package):
    assert rows[-1] == {'reason': 'build-finished', 'success': True}
    matches = [row for row in rows if row.get('reason') == 'compiler-artifact' and row.get('executable') and row['target']['name'] == name and row['target']['kind'] == [kind]]
    assert len(matches) == 1
    row = matches[0]
    assert row['manifest_path'] == str(source / package / 'Cargo.toml')
    assert row['package_id'].startswith('path+file://' + str(source / package) + '#')
    assert row['profile']['opt_level'] == '3' and row['profile']['debuginfo'] == 0
    assert row['profile']['test'] == (kind != 'example') and not row['profile']['debug_assertions'] and not row['profile']['overflow_checks']
    assert row['features'] == ([] if package == 'davinci/vize_l2' else ['default', 'native']), 'unexpected feature recipe'
    expected_source = source / package / ('src/lib.rs' if kind == 'lib' else ('examples/' if kind == 'example' else 'tests/') + name + '.rs')
    assert row['target']['src_path'] == str(expected_source), 'foreign executable target source'
    assert row['fresh'] is False, 'expected a newly produced executable in the isolated target'
    binary = Path(row['executable'])
    assert binary.is_relative_to(target) and binary.resolve().is_relative_to(target.resolve())
    assert target.is_dir() and not target.is_symlink() and binary.is_file() and not binary.is_symlink()
    with binary.open('rb') as stream: header = stream.read(64)
    assert len(header) == 64 and header[:7] == b'\x7fELF\x02\x01\x01', 'expected an ELF64 little-endian executable'
    assert struct.unpack_from('<HHI', header, 16) in [(2, 62, 1), (3, 62, 1)], 'unexpected ELF type/machine/version'
    return binary, row


def selected_provider(url, provider):
    parsed = urlparse(url)
    assert parsed.scheme == 'file' and parsed.netloc == '', 'expected a local provider module URL'
    path = Path(unquote(parsed.path)).resolve()
    assert path.is_relative_to(provider.resolve()) and path.is_file(), 'selected Vue escaped retained provider'
    return {'path': str(path), 'sha256': sha(path.read_bytes())}


def local_packages(rows, source, paths):
    packages = {}
    for row in rows:
        if row.get('reason') != 'compiler-artifact': continue
        manifest_path = Path(row['manifest_path'])
        local = row['package_id'].startswith('path+file://')
        if local:
            assert manifest_path.resolve().is_relative_to(source.resolve()), 'foreign local dependency escaped retained source'
        if manifest_path.is_relative_to(source):
            assert manifest_path.resolve().is_relative_to(source.resolve()), 'local dependency symlink escaped source'
            relative = str(manifest_path.relative_to(source).parent)
            assert relative == '.' or '.' in paths or any(relative == path or relative.startswith(path + '/') for path in paths), 'compiled local package outside retained source archive'
            assert row['package_id'].startswith('path+file://' + str(manifest_path.parent) + '#'), 'mixed local package identity'
            packages[row['package_id']] = {'manifest': row['manifest_path'], 'features': row['features'], 'profile': row['profile']}
    assert packages, 'no actual local package compilation receipts'
    return packages


def archive(role, root, commit, paths, out, command):
    label = role + '-original-archive'
    command(label, ['git', 'archive', '--format=tar.gz', commit, '--', *paths], cwd=root)
    raw = out / 'raw' / (label + '.stdout')
    retained = out / ('original-' + role + '.tar.gz')
    shutil.copy2(raw, retained)
    return {'commit': commit, 'paths': paths, 'sha256': sha(retained.read_bytes()), 'bytes': retained.stat().st_size, 'retainedBeforeBuild': True}


def prepare_repositories(roles, out, manifest, records, command):
    for role, root, commit, sparse, paths in roles:
        assert Path(custody.git(root, 'rev-parse', '--show-toplevel').decode().strip()).resolve() == root.resolve(), 'repository root required'
        before = custody.tracked_receipt(root, commit, sparse=sparse)
        records.append({'role': role, 'root': root, 'commit': commit, 'sparse': sparse, 'overlays': {}, 'before': before})
        manifest['repositoriesBefore'][role] = before
        atomic(out / 'manifest.json', manifest)
        manifest['archives'][role] = archive(role, root, commit, paths, out, command)
        atomic(out / 'manifest.json', manifest)


def provider_receipt(root):
    digest = hashlib.sha256()
    files = size = 0
    for path in sorted(root.rglob('*')):
        if path.is_dir() and not path.is_symlink(): continue
        data = os.fsencode(os.readlink(path)) if path.is_symlink() else path.read_bytes()
        mode = 'symlink' if path.is_symlink() else str(path.stat().st_mode & 0o777)
        digest.update(str(path.relative_to(root)).encode()+b'\0'+mode.encode()+b'\0'+sha(data).encode()+b'\n')
        files += 1
        size += len(data)
    return {'files':files,'bytes':size,'sha256':digest.hexdigest()}


def finalize(out, manifest, records, binaries, failure):
    after = {'campaignFailure': None if failure is None else {'type': type(failure).__name__, 'message': str(failure)}, 'repositories': [], 'binaries': [], 'errors': []}
    for record in records:
        try:
            receipt = custody.tracked_receipt(record['root'], record['commit'], record['overlays'], record['sparse'])
            assert receipt['canonicalSha256'] == record['before']['canonicalSha256']
            if not record['overlays']:
                assert receipt['observedSha256'] == record['before']['observedSha256']
            after['repositories'].append({'role': record['role'], 'state': 'verified', 'receipt': receipt})
        except BaseException as error:
            after['errors'].append({'role': record['role'], 'type': type(error).__name__, 'message': str(error)})
    for name, record in binaries.items():
        try:
            actual = sha(record['path'].read_bytes())
            retained = sha(record['retained'].read_bytes())
            assert actual == retained == record['beforeSha256']
            after['binaries'].append({'name': name, 'state': 'verified', 'sha256': actual})
        except BaseException as error:
            after['errors'].append({'binary': name, 'type': type(error).__name__, 'message': str(error)})
    for role in ['driver', 'source']:
        if not any(row['role'] == role for row in records):
            after['repositories'].append({'role': role, 'state': 'before-not-reached'})
    after['configurations'] = []
    for root, before in manifest.get('configurationsBefore', {}).items():
        try:
            now = custody.config_files(Path(root))
            after['configurations'].append({'root': root, 'before': before, 'after': now})
            assert now == before, 'configuration changed'
        except BaseException as error:
            after['errors'].append({'configuration': root, 'type': type(error).__name__, 'message': str(error)})
    after['archives'] = []
    for role, archive in manifest.get('archives', {}).items():
        try:
            path = out / ('original-' + role + '.tar.gz')
            assert path.is_file() and sha(path.read_bytes()) == archive['sha256']
            after['archives'].append({'role': role, 'state': 'verified', 'sha256': archive['sha256']})
        except BaseException as error:
            after['errors'].append({'archive': role, 'type': type(error).__name__, 'message': str(error)})
    if 'providerBefore' in manifest:
        try:
            after['provider'] = provider_receipt(out / 'vue-provider')
            assert after['provider'] == manifest['providerBefore'], 'provider changed'
            assert sha((out / 'vue-provider.tar.gz').read_bytes()) == manifest['providerArchiveSha256'], 'provider archive changed'
        except BaseException as error:
            after['errors'].append({'provider': True, 'type': type(error).__name__, 'message': str(error)})
    try:
        bridge.verify_inputs(manifest)
        after['runtimeInputs'] = {'state': 'verified' if 'runtimeInputFilesBefore' in manifest else 'not-reached', 'files': manifest.get('runtimeInputFilesBefore', [])}
    except BaseException as error:
        after['errors'].append({'runtimeInputs': True, 'type': type(error).__name__, 'message': str(error)})
    after['state'] = 'verified' if not after['errors'] else 'refused'
    atomic(out / 'custody-after.json', after)
    manifest['custodyAfter'] = after
    atomic(out / 'manifest.json', manifest)
    assert not after['errors'], 'functional source/binary custody refused'


def main(driver, source, out):
    driver, source, out = driver.resolve(), source.resolve(), out.resolve()
    assert not out.exists(), 'refusing reused functional output'
    out.mkdir(parents=True)
    raw = out / 'raw'
    manifest = {'schema': 'vize.options-binding.functional', 'source': SOURCE, 'scope': 'functional full packets only; no latency/allocation/instruction qualification', 'repositoriesBefore': {}, 'archives': {}, 'binaries': {}, 'custodyAfter': {'state': 'not-reached'}, 'state': 'preflight'}
    atomic(out / 'manifest.json', manifest)
    records, binaries = [], {}
    def save(key, value):
        manifest[key] = value
        atomic(out / 'manifest.json', manifest)
    def command(label, argv, **kwargs):
        save('activeCommand', {'label': label, 'argv': [str(arg) for arg in argv], 'state': 'starting'})
        return custody.recorded(raw, label, [str(arg) for arg in argv], **kwargs)
    def campaign():
        driver_sha = custody.git(driver, 'rev-parse', 'HEAD').decode().strip()
        assert driver_sha == os.environ['GITHUB_SHA'] == os.environ['GITHUB_WORKFLOW_SHA']
        assert custody.git(source, 'rev-parse', 'HEAD').decode().strip() == SOURCE
        selected=[entry[2:].decode() for entry in custody.git(driver,'ls-files','-t','-z').split(b'\0') if entry and not entry.startswith(b'S ')]
        roles=[('driver',driver,driver_sha,True,selected),('source',source,SOURCE,False,['.'])]
        prepare_repositories(roles,out,manifest,records,command)
        save('configurationsBefore', {str(source): custody.config_files(source)})
        save('cargoLockSha256', sha((source / 'Cargo.lock').read_bytes()))
        save('publicInputSuccessorBeforeBuild', public_input_successor(HERE, source))
        shutil.copy2(source / 'Cargo.lock', out / 'Cargo.lock')
        inherited = inherited_overrides(os.environ)
        save('inheritedOverrides', inherited)
        assert not inherited, 'unexpected compiler/profile/Node override'
        tools = {}
        actual_rust = {}
        for name in ['rustc', 'cargo']:
            actual_rust[name] = command('rustup-which-' + name, ['rustup', 'which', '--toolchain', '1.100.0', name]).decode().strip()
            assert Path(actual_rust[name]).is_file()
            save('actualRustExecutables', actual_rust)
        for name, argv in [('rustc',[actual_rust['rustc'],'-Vv']),('cargo',[actual_rust['cargo'],'--version']),('node',['node','--version']),('npm',['npm','--version'])]:
            data = command(name, argv)
            tools[name] = {'stdout': data.decode(), 'sha256': sha(data), 'executable': str(Path(shutil.which(argv[0])).resolve()), 'executableSha256': sha(Path(shutil.which(argv[0])).resolve().read_bytes())}
            save('toolchain', tools)
        assert 'release: 1.100.0\n' in tools['rustc']['stdout'] and tools['node']['stdout'] == 'v24.14.0\n'
        # An isolated exact-version Vue provider never mutates either Git tree.
        provider = out / 'vue-provider'
        provider.mkdir()
        package = {'private': True, 'type': 'module', 'dependencies': {'vue': '3.5.35', '@pkl-community/pkl': '0.27.2', '@babel/parser': '7.29.17'}}
        atomic(provider / 'package.json', package)
        command('vue-install', ['npm','install','--ignore-scripts','--no-audit','--no-fund','--registry=https://registry.npmjs.org'], cwd=provider, timeout=600)
        command('vue-provider-tree', ['npm','ls','--all','--json'], cwd=provider)
        save('providerLockSha256', sha((provider / 'package-lock.json').read_bytes()))
        save('providerBefore',provider_receipt(provider))
        command('vue-provider-archive',['tar','-C',provider,'-czf',out/'vue-provider.tar.gz','.'])
        save('providerArchiveSha256',sha((out/'vue-provider.tar.gz').read_bytes()))
        provider_env = {**os.environ, 'NODE_PATH': str(provider / 'node_modules'), 'NODE_ENV': 'development', 'PATH': str(provider / 'node_modules/.bin') + os.pathsep + os.environ['PATH']}
        vue_probe = json.loads(command('vue-resolution-before-use', ['node', '--input-type=module', '-e', 'import {createRequire} from "node:module";import {pathToFileURL} from "node:url";const r=createRequire(process.argv[1]);process.stdout.write(JSON.stringify({vueUrl:pathToFileURL(r.resolve("vue/dist/vue.runtime.esm-bundler.js")).href,version:r("vue/package.json").version}));', str(source / 'npm/devtools/package.json')], env=provider_env))
        assert vue_probe['version'] == '3.5.35'
        save('selectedVueBeforeUse', selected_provider(vue_probe['vueUrl'], provider))
        save('selectedVueUrlBeforeUse', vue_probe['vueUrl'])
        for ancestor in (source / 'tests/fixtures/sfc/options-api.pkl').parents:
            for suffix in ['node_modules/.bin/pkl', 'node_modules/@pkl-community/pkl/pkl']:
                assert not (ancestor / suffix).exists(), 'ancestor PKL could override the retained provider'
        pkl = provider / 'node_modules/.bin/pkl'
        assert shutil.which('pkl', path=provider_env['PATH']) == str(pkl)
        pkl_version = command('pkl-version-before-use', [pkl, '--version'], env=provider_env).decode()
        assert re.search(r'\b0\.27\.2\b', pkl_version)
        save('selectedPklBeforeUse', {'wrapper': str(pkl), 'version': pkl_version})

        host = json.loads(command('host-model-controls', ['node', HERE / 'host-controls.mjs', source], env=provider_env, timeout=60))
        assert host['vueVersion'] == '3.5.35' and len(host['rows']) == 8
        assert selected_provider(host['vueUrl'], provider) == manifest['selectedVueBeforeUse']
        atomic(out / 'host-model-controls.json', host)
        save('hostModelControls', {'rows': 8, 'vueUrl': host['vueUrl'], 'scope': host['scope']})
        runtime_script = bridge.prepare(HERE, source, out, manifest, atomic, command, provider_env)
        target = out / 'target'
        assert not target.exists() and not target.is_symlink()
        save('targetBefore', {'path': str(target), 'existed': False, 'symlink': False})
        build_overrides = {'CARGO_TARGET_DIR': str(target), 'CARGO_INCREMENTAL': '0', 'RUSTC': tools['rustc']['executable'], 'RUSTC_WRAPPER': '', 'RUSTC_WORKSPACE_WRAPPER': '', 'RUSTUP_TOOLCHAIN': '1.100.0'}
        build_env = {**os.environ, **build_overrides}
        save('effectiveBuildEnvironment', {**build_overrides, 'profile': PROFILE})
        def retain(binary, artifact, name):
            retained = out / 'binaries' / name
            retained.parent.mkdir(exist_ok=True)
            shutil.copy2(binary, retained)
            digest = sha(binary.read_bytes())
            assert sha(retained.read_bytes()) == digest
            binaries[name] = {'path': binary, 'retained': retained, 'beforeSha256': digest}
            manifest['binaries'][name] = {'actual': str(binary), 'retained': str(retained), 'beforeSha256': digest, 'bytes': binary.stat().st_size, 'cargoArtifact': artifact}
            atomic(out / 'manifest.json', manifest)
        def build(label, args):
            assert set(manifest['archives']) == {'driver','source'} and all(row['retainedBeforeBuild'] for row in manifest['archives'].values())
            save('activeBuild', {'label': label, 'argv': args, 'source': SOURCE})
            data = command(label, args, cwd=source, env=build_env, timeout=3600)
            rows = [json.loads(line) for line in data.splitlines()]
            assert rows[-1] == {'reason': 'build-finished', 'success': True}
            manifest.setdefault('compiledLocalPackages', {})[label] = local_packages(rows, source, manifest['archives']['source']['paths'])
            atomic(out / 'manifest.json', manifest)
            return rows
        l2 = ['vue_options_binding_projection','vue_options_local_returns','vue_options_prototype_returns','vue_options_facts']
        args = [actual_rust['cargo'],'test','--locked','--profile',PROFILE,'--no-run','--message-format=json','-p','vize_l2','--lib']
        for name in l2: args += ['--test', name]
        rows = build('build-l2', args)
        tests = []
        for name, kind in [('vize_l2','lib'), *[(name,'test') for name in l2]]:
            binary, artifact = executable(rows, source, target, name, kind, 'davinci/vize_l2')
            retain(binary, artifact, name)
            tests.append((name,binary))
        def run_tests(name, binary, env, package):
            listed=command('list-'+name,[binary,'--list','--format=terse'],cwd=source/package,env=env,timeout=60).decode()
            ignored=command('ignored-'+name,[binary,'--list','--ignored','--format=terse'],cwd=source/package,env=env,timeout=60).decode()
            all_names=re.findall(r'^(.*): test$',listed,re.M)
            ignored_names=re.findall(r'^(.*): test$',ignored,re.M)
            expected=len(all_names)-len(ignored_names)
            assert expected>0 and len(all_names)==len(set(all_names))
            stdout = command('run-'+name, [binary,'--test-threads=1','--nocapture'], cwd=source/package,env=env, timeout=1800).decode()
            passed=test_result(stdout,minimum=expected,ignored=len(ignored_names))
            assert passed==expected
            manifest.setdefault('executedTests',{})[name] = {'passed':passed,'ignored':ignored_names,'compiledNames':all_names}
            atomic(out / 'manifest.json', manifest)
        l2_env = {**build_env, **{key: provider_env[key] for key in ['PATH', 'NODE_PATH', 'NODE_ENV']}, 'CARGO_MANIFEST_DIR': str(source / 'davinci/vize_l2'), 'INSTA_UPDATE': 'no'}
        save('l2TestEnvironment', {key: l2_env[key] for key in ['PATH','NODE_PATH','NODE_ENV','CARGO_MANIFEST_DIR','INSTA_UPDATE']})
        for name, binary in tests:
            run_tests(name, binary, l2_env, 'davinci/vize_l2')
        for name in ['packed_ids_keep_native_storage_and_debug_representation','uncertainty_joins_follow_all_priority_orders']:
            assert re.search(r'^test .*::'+name+r' \.\.\. ok$', (raw/'run-vize_l2.stdout').read_text(), re.M)
        sfc = ['options_binding_priority','options_return_scope','shared_original_program']
        args = [actual_rust['cargo'],'test','--locked','--profile',PROFILE,'--no-run','--message-format=json','-p','vize_atelier_sfc','--lib']
        for name in sfc: args += ['--test',name]
        rows = build('build-sfc', args)
        sfc_lib, artifact = executable(rows, source, target, 'vize_atelier_sfc', 'lib', 'crates/vize_atelier_sfc')
        retain(sfc_lib, artifact, 'vize_atelier_sfc')
        sfc_binaries = {}
        for name in sfc:
            binary, artifact = executable(rows, source, target, name, 'test', 'crates/vize_atelier_sfc')
            retain(binary, artifact, name)
            sfc_binaries[name] = binary
        sfc_env = {**build_env, **{key: provider_env[key] for key in ['PATH', 'NODE_PATH', 'NODE_ENV']}, 'CARGO_MANIFEST_DIR': str(source / 'crates/vize_atelier_sfc'), 'INSTA_UPDATE': 'no'}
        save('sfcTestEnvironment', {key: sfc_env[key] for key in ['PATH','NODE_PATH','NODE_ENV','CARGO_MANIFEST_DIR','INSTA_UPDATE']})
        for suffix in ['js', 'ts']:
            name = 'snapshot_tests::test_options_api_' + suffix + '_snapshots'
            stdout = command('run-original-' + suffix + '-snapshots', [sfc_lib, '--exact', name, '--test-threads=1', '--nocapture'], cwd=source/'crates/vize_atelier_sfc',env=sfc_env, timeout=1800).decode()
            manifest.setdefault('executedTests', {})[name] = {'passed': test_result(stdout, names=[name]), 'ignored': []}
            assert manifest['executedTests'][name]['passed'] == 1
            atomic(out / 'manifest.json', manifest)
        name = 'compile::props_destructure_tests::default_and_enabled_props_destructure_have_the_same_reactive_output'
        stdout = command('run-current-default-props-destructure', [sfc_lib, '--exact', name, '--test-threads=1', '--nocapture'], cwd=source/'crates/vize_atelier_sfc', env=sfc_env, timeout=1800).decode()
        assert test_result(stdout, names=[name]) == 1
        manifest.setdefault('executedTests', {})[name] = {'passed': 1, 'ignored': []}
        atomic(out / 'manifest.json', manifest)
        for name, binary in sfc_binaries.items():
            env = {**sfc_env, 'VIZE_OPTIONS_BINDING_RUNTIME_OUTPUT': str(out/'sfc-new-packets.json')}
            run_tests(name, binary, env, 'crates/vize_atelier_sfc')
        new_packets = json.loads((out/'sfc-new-packets.json').read_text())
        new_spec = json.loads((source/'crates/vize_atelier_sfc/tests/fixtures/options-binding-priority/cases.json').read_text())
        assert len(new_packets['rows']) == len(new_spec['cases']) == 71
        env = {**provider_env, 'VIZE_OPTIONS_BINDING_PAIR_CAPTURE': str(out / 'runtime-new-pairs.jsonl')}
        runtime = command('runtime-new', [tools['node']['executable'],runtime_script,out/'sfc-new-packets.json',source], env=env, timeout=300)
        runtime = json.loads(runtime)
        assert runtime['vueVersion'] == '3.5.35' and len(runtime['results']) == 142
        assert runtime['vueUrl'] == manifest['selectedVueUrlBeforeUse']
        assert selected_provider(runtime['vueUrl'], provider) == manifest['selectedVueBeforeUse']
        assert {(row['id'],row['context']) for row in runtime['results']} == {(case['id'],context) for case in new_spec['cases'] for context in ['root','child']}
        assert bridge.validate_pairs(out / 'runtime-new-pairs.jsonl', runtime, new_spec, exact_json) == 142
        atomic(out/'runtime-new.json',runtime)
        overlay_files = {'options_functional_native_facts.rs':'native_facts.rs','options_functional_public.rs':'public_main.rs','options_original_public_capture.rs':'options_explicit_public_capture.rs'}
        record = next(row for row in records if row['role']=='source')
        for dest, origin in overlay_files.items():
            relative = 'crates/vize_atelier_sfc/examples/'+dest
            path = source/relative
            assert not path.exists()
            data = (HERE/origin).read_bytes()
            record['overlays'][relative] = data
            path.write_bytes(data)
        save('overlays', {path: sha(data) for path,data in record['overlays'].items()})
        args = [actual_rust['cargo'],'build','--locked','--profile',PROFILE,'--message-format=json','-p','vize_atelier_sfc','--example','options_functional_native_facts','--example','options_functional_public']
        rows = build('build-complete-captures', args)
        captures = {}
        for name in ['options_functional_native_facts','options_functional_public']:
            binary, artifact = executable(rows, source, target, name, 'example', 'crates/vize_atelier_sfc')
            retain(binary, artifact, name)
            captures[name] = binary
        command('capture-native', [captures['options_functional_native_facts'],HERE/'native-cases.json',out/'native-facts.json',HERE/'native-facts.expected.json'], env=build_env, timeout=300)
        same_native(json.loads((out/'native-facts.json').read_text()),json.loads((HERE/'native-facts.expected.json').read_text()))
        command('capture-original180-explicit-inputs', [captures['options_functional_public'],ORIGINAL/'cases.json.txt',out/'original180.json'], env=build_env, timeout=600)
        same_public(json.loads((out/'original180.json').read_text()),json.loads((ORIGINAL/'previous.expected.json.txt').read_text()))
        command('clippy-production', [actual_rust['cargo'],'clippy','--locked','--profile',PROFILE,'-p','vize_l2','-p','vize_atelier_sfc','--lib','--','-D','warnings'], cwd=source, env=build_env, timeout=3600)
        save('functionalCounts', {'originalFullPackets':180,'nativeFalseFullFactPackets':41,'newFullSfcPackets':71,'actualVueRootChildResults':142,'originalJsTsOptionsSnapshotSuites':2,'currentDefaultPropsDestructureControls':1})
    custody.guarded(campaign, lambda failure: finalize(out,manifest,records,binaries,failure))
    save('state','complete-functional-only')
    atomic(out/'summary.json',{'source':SOURCE,'state':'complete-functional-only','counts':manifest['functionalCounts'],'executedTests':manifest['executedTests'],'noPerformanceQualification':True})


def self_test():
    baseline = json.loads((ORIGINAL/'previous.expected.json.txt').read_text())
    same_public(baseline,baseline)
    bad = json.loads(json.dumps(baseline));bad['rows'][0]['result']={'changed':True}
    for case in [bad,{'rows':baseline['rows'][:-1]}]:
        try: same_public(case,baseline)
        except AssertionError: pass
        else: raise AssertionError('changed/missing complete packet admitted')
    for text in ['test result: ok. 0 passed; 0 failed; 0 ignored;','test result: ok. 1 passed; 0 failed; 1 ignored;','test result: FAILED. 1 passed; 1 failed; 0 ignored;']:
        try: test_result(text)
        except AssertionError: pass
        else: raise AssertionError('vacuous/ignored/failed test run admitted')
    assert test_result('test owned ... ok\ntest result: ok. 1 passed; 0 failed; 0 ignored;',names=['owned'])==1
    controls = importlib.util.spec_from_file_location('functional_controls', HERE / 'controls.py')
    module = importlib.util.module_from_spec(controls)
    controls.loader.exec_module(module)
    module.run(sys.modules[__name__])
    print('6 complete-packet/test-execution controls plus custody/partial controls passed; no native invocation')


if __name__ == '__main__':
    if sys.argv[1:] == ['--self-test']:
        self_test()
    elif len(sys.argv) == 4 and sys.argv[1] == '--kill-control-child':
        controls = importlib.util.spec_from_file_location('functional_controls', HERE / 'controls.py')
        module = importlib.util.module_from_spec(controls)
        controls.loader.exec_module(module)
        module.kill_child(sys.modules[__name__], Path(sys.argv[2]), Path(sys.argv[3]))
    else:
        main(*[Path(value) for value in sys.argv[1:]])
