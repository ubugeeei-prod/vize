"""ONE FIRST missing pure-source original104 instruction pair; Actions only."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tarfile
import time
from urllib.parse import unquote, urlsplit
sys.dont_write_bytecode = True
from custody import (sha, git, tracked_receipt, atomic_json, checkpoint,
                     source_archive_paths, recorded, config_files, guarded)


def tree(root, commit):
    result = {}
    for row in git(root, 'ls-tree', '-r', '--full-tree', '-z', commit).split(b'\0'):
        if row:
            entry, name = row.split(b'\t', 1)
            result[name.decode()] = entry.decode()
    return result


def runtime_entry(name):
    rust = name.endswith('.rs') and ('/src/' in name or Path(name).name == 'build.rs'
           or name.startswith(('vendor/', 'patches/', 'third_party/')))
    embedded = (name.startswith(('crates/', 'davinci/', 'upstream/')) and '/src/' in name
                or name == 'npm/cli/schemas/vize.config.schema.json')
    cargo = Path(name).name in ['Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml'] or name.startswith('.cargo/')
    return rust or embedded or cargo


def equivalent_sources(roots, sources):
    maps = {role: tree(root, sources[role]) for role, root in roots.items()}
    original = {p: v for p, v in maps['original'].items() if runtime_entry(p)}
    baseline = {p: v for p, v in maps['base'].items() if runtime_entry(p)}
    assert original == baseline, 'original9c51 and owningea036 runtime/Cargo/config differ'
    changed = {p for p in maps['head'].keys() | maps['current'].keys()
               if maps['head'].get(p) != maps['current'].get(p)}
    marker = 'davinci/vize_l4/src/targets/dom/artifact/js_comment.rs'
    assert changed == {marker}, 'current successor is not strictly test-only'
    before = (roots['head']/marker).read_bytes().split(b'#[cfg(test)]', 1)[0]
    after = (roots['current']/marker).read_bytes().split(b'#[cfg(test)]', 1)[0]
    assert before == after
    bench_inputs = {role: {p: v for p, v in entries.items() if '/benches/' in p or
                    p.startswith('tools/benchmarks/crates/davinci_harness/')}
                    for role, entries in maps.items()}
    assert all(value == bench_inputs['base'] for value in bench_inputs.values()), 'original native benchmark/harness input tree changed'
    return {'originalRuntimeEntries': original, 'originalOwningRuntimeExact': True,
            'originalOwningOtherDifferences': {p: {'original': maps['original'].get(p),
                'owning': maps['base'].get(p)} for p in maps['original'].keys() | maps['base'].keys()
                if maps['original'].get(p) != maps['base'].get(p)},
            'originalBenchmarkInputEntries': bench_inputs['base'],
            'headCurrentChangedPaths': sorted(changed), 'productionPrefixBytes': len(before),
            'productionPrefixSha256': sha(before), 'headCurrentRuntimeExact': True}


def validate_artifacts(rows, root, target, suites):
    terminal = [r for r in rows if r.get('reason') == 'build-finished']
    assert len(terminal) == 1 and terminal[0] == rows[-1] and terminal[0]['success'] is True
    executable = [r for r in rows if r.get('reason') == 'compiler-artifact' and
                  r.get('executable') and 'bench' in r['target']['kind']]
    assert len(executable) == len(suites) == 13
    selected = []
    for suite in suites:
        expected = Path(suite['source'])
        matches = [r for r in executable if Path(r['target']['src_path']).resolve() == expected]
        assert len(matches) == 1
        row = matches[0]
        assert row['target']['name'] == suite['bench']
        assert row['target']['kind'] == ['bench'] and row['target']['crate_types'] == ['bin']
        package = expected.parent.parent
        assert Path(row['manifest_path']).resolve() == package/'Cargo.toml'
        identity = row['package_id']
        assert identity.startswith('path+file:') and '#' in identity
        assert Path(unquote(urlsplit(identity.removeprefix('path+')).path)).resolve() == package
        assert row['fresh'] is False
        assert {k: row['profile'][k] for k in ['opt_level', 'debuginfo', 'debug_assertions', 'overflow_checks']} == {
            'opt_level': '3', 'debuginfo': 0, 'debug_assertions': False, 'overflow_checks': False}
        image = Path(row['executable']).resolve()
        assert image.is_relative_to(target.resolve()) and image.is_file()
        with image.open('rb') as stream:
            assert stream.read(4) == b'\x7fELF'
        selected.append({**suite, 'artifact': row, 'image': image})
    return selected


def original_build_args(suites, toolchain='1.100.0'):
    argv = [f'+{toolchain}', 'bench', '--locked', '--no-run', '--profile', 'ci-opt',
            '--features', 'davinci_harness/instruction-counts', '--message-format=json']
    for pkg in dict.fromkeys(s['pkg'] for s in suites):
        argv += ['-p', pkg]
    for bench in dict.fromkeys(s['bench'] for s in suites):
        argv += ['--bench', bench]
    return argv


def validate_source_archive(data, before):
    expected = {entry['path']: entry for entry in before['entries']
                if entry['state'] in ['regular', 'symlink']}
    seen = {}
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:gz') as archive:
        for member in archive:
            if member.isdir():
                continue
            name = member.name.removeprefix('./')
            assert name in expected and name not in seen, ('unexpected/duplicate archived input', name)
            entry = expected[name]
            if entry['state'] == 'symlink':
                assert member.issym()
                content = os.fsencode(member.linkname)
            else:
                assert member.isfile()
                assert bool(member.mode & 0o100) == (entry['mode'] == '100755')
                content = archive.extractfile(member).read()
            digest = hashlib.sha1(b'blob '+str(len(content)).encode()+b'\0'+content).hexdigest()
            assert digest == entry['actualBlob'], ('changed archived input', name)
            seen[name] = digest
    assert set(seen) == set(expected), ('missing archived inputs', sorted(set(expected)-set(seen)))
    return {'trackedBlobs': len(seen), 'completeTrackedBlobSetVerified': True,
            'pathBlobVectorSha256': sha(json.dumps(seen, sort_keys=True).encode())}


def finalize(records, images, configurations, archives, out, manifest, failure):
    result = {'failure': None if failure is None else {'type': type(failure).__name__, 'message': str(failure)},
              'sources': [], 'images': [], 'configurations': [], 'archives': [], 'errors': []}
    if failure is None:
        try:
            assert len(records) == 5 and {r['role'] for r in records} == {'driver', 'base', 'head', 'original', 'current'}
            assert all('before' in r for r in records)
            assert set(archives) == {'driver', 'base', 'head', 'original', 'current'}
            assert len([k for k in images if k.startswith(('base/', 'head/'))]) == 26
            assert {'toolchain/cargo', 'toolchain/rustc', 'toolchain/wild'}.issubset(images)
        except AssertionError:
            result['errors'].append({'completePopulation': 'missing original source/image/archive custody'})
    for record in records:
        try:
            if not record['root'].exists():
                assert failure is not None and 'before' not in record
                result['sources'].append({'role': record['role'], 'state': 'not-reached'})
                continue
            after = tracked_receipt(record['root'], record['commit'])
            assert failure is not None or 'before' in record
            if 'before' in record:
                assert after['observedSha256'] == record['before']['observedSha256']
                assert after['root'] == record['before']['root']
            result['sources'].append({'role': record['role'], 'receipt': after})
        except BaseException as error:
            result['errors'].append({'source': record['role'], 'error': str(error)})
    for role, image in images.items():
        try:
            values = {str(path): sha(path.read_bytes()) for path in image['paths']}
            assert set(values.values()) == {image['sha256']}
            result['images'].append({'role': role, 'paths': values})
        except BaseException as error:
            result['errors'].append({'image': role, 'error': str(error)})
    for root, before in configurations.items():
        try:
            after = config_files(Path(root)); assert after == before
            result['configurations'].append({'root': root, 'before': before, 'after': after})
        except BaseException as error:
            result['errors'].append({'configuration': root, 'error': str(error)})
    for role, archive in archives.items():
        try:
            assert sha(Path(archive['path']).read_bytes()) == archive['sha256']
            result['archives'].append({'role': role, **archive})
        except BaseException as error:
            result['errors'].append({'archive': role, 'error': str(error)})
    result['state'] = 'refused' if result['errors'] else ('partial' if failure is not None else 'complete')
    atomic_json(out/'custody-after.json', result)
    checkpoint(out, manifest, 'custodyAfter', result)
    assert not result['errors'], result['errors']


def main():
    assert sys.argv[1:] == ['--actions'] and sys.platform == 'linux'
    assert os.uname().machine == 'x86_64'
    assert os.environ['GITHUB_ACTIONS'] == 'true' and os.environ['GITHUB_RUN_ATTEMPT'] == '1'
    here = Path(__file__).resolve().parent
    driver = Path(git(here, 'rev-parse', '--show-toplevel').decode().strip()).resolve()
    freeze = json.loads((here/'freeze.json').read_text())
    sources = freeze['sources']
    assert os.environ['BASE_SHA'] == sources['base'] and os.environ['HEAD_SHA'] == sources['head']
    driver_sha = os.environ['DRIVER_SHA']
    assert re.fullmatch('[0-9a-f]{40}', driver_sha)
    scratch = Path(os.environ['RUNNER_TEMP']).resolve()
    out = scratch/'root-dom-pure-instructions'
    assert not out.exists() and not out.is_symlink()
    out.mkdir()
    raw = out/'commands'
    roots = {role: scratch/f'root-dom-instruction-{role}-source' for role in sources}
    records = [{'role': 'driver', 'root': driver, 'commit': driver_sha}]
    records += [{'role': role, 'root': root, 'commit': sources[role]} for role, root in roots.items()]
    images, configurations, archives = {}, {}, {}
    manifest = {'schema': 1, 'sources': sources, 'driver': driver_sha,
                'reason': freeze['reason'], 'custodyAfter': {'state': 'not-reached'},
                'expected': {k: freeze[k] for k in ['count', 'suites', 'repetitions', 'processes',
                                                   'positiveWindows', 'terminationZeroDumps']},
                'acceptance': 'not-assessed', 'state': 'preparing'}
    checkpoint(out, manifest, 'sourceBefore', {})
    deadline = time.monotonic() + 300 * 60

    def save():
        atomic_json(out/'manifest.json', manifest)

    def command(label, argv, cwd=None, env=None, timeout=7200, allow_judge_failure=False):
        remaining = int(deadline - time.monotonic())
        assert remaining > 0, 'campaign deadline; reserve final custody/upload time'
        timeout = min(timeout, remaining)
        checkpoint(out, manifest, 'activeCommand', {'label': label, 'argv': argv,
                   'cwd': str(cwd) if cwd else None, 'originalJudge': allow_judge_failure})
        try:
            return recorded(raw, label, argv, cwd=cwd, env=env, timeout=timeout)
        except AssertionError:
            receipt = json.loads((raw/(label+'.status.json')).read_text())
            if not allow_judge_failure or receipt.get('state') != 'completed' or receipt.get('returncode') != 1:
                raise
            manifest.setdefault('negativeOriginalJudges', []).append(label)
            save()
            return (raw/(label+'.stdout')).read_bytes()

    def keep_archive(label, root, commit, paths):
        data = command(label+'-archive', ['git', 'archive', '--format=tar.gz', commit, '--', *paths], cwd=root)
        record = next(row for row in records if row['role'] == label)
        contents = validate_source_archive(data, record['before'])
        path = out/(label+'-source.tar.gz')
        with path.open('wb') as stream:
            stream.write(data); stream.flush(); os.fsync(stream.fileno())
        archives[label] = {'path': str(path), 'sha256': sha(data), 'paths': paths, 'contents': contents}
        checkpoint(out, manifest, 'sourceArchives', archives)

    def keep_image(role, path):
        data = path.read_bytes()
        assert data.startswith(b'\x7fELF')
        destination = out/'binaries'/role
        destination.parent.mkdir(parents=True, exist_ok=True)
        assert not destination.exists()
        with destination.open('wb') as stream:
            stream.write(data); stream.flush(); os.fsync(stream.fileno())
        assert sha(destination.read_bytes()) == sha(data)
        images[role] = {'paths': [path, destination], 'sha256': sha(data), 'bytes': len(data)}
        checkpoint(out, manifest, 'imagesBefore', {k: {**v, 'paths': [str(p) for p in v['paths']]}
                                                   for k, v in images.items()})
        return destination

    def finish(failure):
        return finalize(records, images, configurations, archives, out, manifest, failure)

    def campaign():
        records[0]['before'] = tracked_receipt(driver, driver_sha)
        checkpoint(out, manifest, 'driverBefore', records[0]['before'])
        keep_archive('driver', driver, driver_sha, ['.'])
        rustc = command('rustc', ['rustc', '+1.100.0', '-vV']).decode().strip()
        assert rustc.splitlines()[0] == freeze['rustc'] and 'host: x86_64-unknown-linux-gnu' in rustc
        checkpoint(out, manifest, 'rustc', rustc)
        checkpoint(out, manifest, 'cargo', command('cargo-version', ['cargo', '+1.100.0', '-V']).decode().strip())
        assert manifest['cargo'].startswith('cargo 1.100.0 ')
        checkpoint(out, manifest, 'valgrind', command('valgrind-version', ['valgrind', '--version']).decode().strip())
        assert manifest['valgrind'] == 'valgrind-3.22.0'
        checkpoint(out, manifest, 'libc', command('glibc-version', ['getconf', 'GNU_LIBC_VERSION']).decode().strip())
        assert manifest['libc'] == 'glibc 2.39'
        checkpoint(out, manifest, 'hostEnvironment', {
            'uname': command('uname', ['uname', '-a']).decode().strip(),
            'cpu': Path('/proc/cpuinfo').read_text(),
            'dpkg': command('packages', ['dpkg-query', '-W', 'valgrind', 'libc6']).decode().strip()})
        environment = {k: v for k, v in os.environ.items() if re.fullmatch(
            r'RUSTFLAGS|RUSTDOCFLAGS|RUSTC|RUSTC_BOOTSTRAP|RUSTC_WRAPPER|RUSTC_WORKSPACE_WRAPPER|RUSTUP_TOOLCHAIN|CARGO_ENCODED_RUSTFLAGS|CARGO_INCREMENTAL|CARGO_PROFILE_.*|CARGO_BUILD_.*|CARGO_TARGET_.*', k)}
        allowed_environment = {'RUSTUP_TOOLCHAIN': '1.100.0', 'CARGO_BUILD_JOBS': '24', 'CARGO_INCREMENTAL': '0'}
        assert all(not value or allowed_environment.get(key) == value for key, value in environment.items()), 'unreviewed compiler/profile/target override'
        checkpoint(out, manifest, 'inheritedCompilerEnvironment', environment)
        for tool in ['cargo', 'rustc']:
            path = Path(command(tool+'-actual-path', ['rustup', 'which', '--toolchain', '1.100.0', tool]).decode().strip())
            keep_image('toolchain/'+tool, path)
        linker = scratch/'wild-install/wild'
        assert linker.is_file()
        checkpoint(out, manifest, 'wildVersion', command('wild-version', [str(linker), '--version']).decode().strip())
        assert '0.9.0' in manifest['wildVersion']
        keep_image('toolchain/wild', linker)
        lock = None
        for record in records[1:]:
            role, root, commit = record['role'], record['root'], record['commit']
            assert not root.exists() and not root.is_symlink()
            command(role+'-clone', ['git', 'clone', '--shared', '--no-checkout', '--no-tags', str(driver), str(root)])
            command(role+'-fetch', ['git', 'fetch', '--no-tags', '--depth', '1',
                    'https://github.com/ubugeeei-prod/vize.git', commit], cwd=root)
            command(role+'-checkout', ['git', 'checkout', '--detach', commit], cwd=root)
            record['before'] = tracked_receipt(root, commit)
            manifest['sourceBefore'][role] = record['before']; save()
            for name, expected in freeze['frozenFiles'].items():
                assert sha((root/name).read_bytes()) == expected, (role, name)
            configurations[str(root)] = config_files(root)
            checkpoint(out, manifest, 'configurationsBefore', configurations)
            data = (root/'Cargo.lock').read_bytes()
            assert lock is None or data == lock; lock = data
            checkpoint(out, manifest, 'lockSha256', sha(data))
            # Include external include_str inputs, original judges and all other
            # tracked assets, not merely Cargo package directories.
            keep_archive(role, root, commit, ['.'])
        checkpoint(out, manifest, 'runtimeEquivalence', equivalent_sources(roots, sources))
        plans, targets = {}, {}
        for role in ['base', 'head']:
            plans[role] = json.loads(command(role+'-plan', ['node', str(here/'oracle.mjs'), 'plan', str(roots[role])]))
            targets[role] = scratch/f'root-dom-instruction-{role}-target'
            assert not targets[role].exists() and not targets[role].is_symlink()
        assert plans['base']['registry'] == plans['head']['registry'] and plans['base']['budgets'] == plans['head']['budgets']
        assert plans['base']['guestEnvironment'] == plans['head']['guestEnvironment']
        assert plans['base']['sourceDateEpoch'] == plans['head']['sourceDateEpoch'] == freeze['sourceDateEpoch']
        checkpoint(out, manifest, 'plans', plans)
        checkpoint(out, manifest, 'targetsBefore', {k: {'path': str(v), 'existed': False} for k, v in targets.items()})
        built = {}
        # Both original source archives and absent-target proofs precede FIRST Cargo.
        for role in ['base', 'head']:
            root, target, plan = roots[role], targets[role], plans[role]
            assert not target.exists() and not target.is_symlink()
            assert tracked_receipt(root, sources[role])['observedSha256'] == manifest['sourceBefore'][role]['observedSha256']
            assert config_files(root) == configurations[str(root)]
            env = {**os.environ, 'CARGO_TARGET_DIR': str(target), 'RUSTFLAGS': '-C target-cpu=x86-64',
                   'SOURCE_DATE_EPOCH': freeze['sourceDateEpoch']}
            argv = ['cargo', *original_build_args(plan['suites'])]
            checkpoint(out, manifest, 'activeBuild', {'role': role, 'argv': argv, 'env': {
                k: env[k] for k in ['CARGO_TARGET_DIR', 'RUSTFLAGS', 'SOURCE_DATE_EPOCH']}})
            rows = [json.loads(line) for line in command(role+'-cargo', argv, cwd=root, env=env).splitlines()]
            built[role] = validate_artifacts(rows, root, target, plan['suites'])
            closure = archives[role]['paths']
            local = {str(Path(row['manifest_path']).parent.relative_to(root)) for row in rows
                     if row.get('reason') == 'compiler-artifact' and row.get('manifest_path')
                     and Path(row['manifest_path']).is_relative_to(root)}
            assert all(any(Path(pkg).is_relative_to(Path(p)) for p in closure) for pkg in local)
            for suite in built[role]:
                keep_image(role+'/'+suite['pkg']+'-'+suite['bench']+'.elf', suite['image'])
            checkpoint(out, manifest, role+'CargoArtifacts', [s['artifact'] for s in built[role]])
        assert [(s['artifact']['features'], s['artifact']['profile']) for s in built['base']] == [
            (s['artifact']['features'], s['artifact']['profile']) for s in built['head']]
        assert len([k for k in images if k.startswith(('base/', 'head/'))]) == 26
        probe_dir = scratch/'instruction-probes'
        assert not probe_dir.exists() and not probe_dir.is_symlink()
        for role in ['base', 'head']:
            root, plan = roots[role], plans[role]
            measured = out/role
            measured.mkdir()
            atomic_json(measured/'environment.json', {
                'run_attempt': 1, 'workflow': os.environ['GITHUB_WORKFLOW'],
                'job': os.environ['GITHUB_JOB'], 'guest_environment': plan['guestEnvironment'],
                'source_date_epoch': freeze['sourceDateEpoch'], **manifest['hostEnvironment']})
            probe_dir.mkdir()
            probes = []
            for index, suite in enumerate(built[role]):
                probe = probe_dir/f'probe-{index:02d}'
                probe.symlink_to(suite['image']); probes.append(probe)
            atomic_json(measured/'binaries.json', [{k: s[k] for k in ['pkg', 'bench']} | {
                'fresh': s['artifact']['fresh'], 'sha256': images[role+'/'+s['pkg']+'-'+s['bench']+'.elf']['sha256']}
                for s in built[role]])
            report = {'schema_version': 1, 'source_commit': sources[role],
                      'recorded_run': f"{os.environ['GITHUB_SERVER_URL']}/{os.environ['GITHUB_REPOSITORY']}/actions/runs/{os.environ['GITHUB_RUN_ID']}",
                      'methodology': {'allocator': 'counting-mimalloc-reserve128m-preinit64m-purgeoff-v1',
                        'flags': 'target-cpu=x86-64;instr-atstart=no;cache-sim=no;branch-sim=no',
                        'fixture_digest': 'input-identity-v2', 'guest_context': 'fixed-env-fixed-argv0-v1',
                        'libc': manifest['libc'], 'libc_dispatch': plan['guestEnvironment']['GLIBC_TUNABLES'],
                        'profile': 'ci-opt', 'rustc': freeze['rustc'], 'target': 'x86_64-unknown-linux-gnu',
                        'valgrind': manifest['valgrind'], 'window_protocol': 'callgrind-client-call-boundary-v1'}, 'runs': []}
            atomic_json(measured/'report-before.json', report)
            for repetition in range(1, 4):
                directory = measured/f'run-{repetition}'
                for index, suite in enumerate(built[role]):
                    image = images[role+'/'+suite['pkg']+'-'+suite['bench']+'.elf']
                    assert all(sha(p.read_bytes()) == image['sha256'] for p in image['paths'])
                    assert probes[index].resolve() == suite['image'] and sha(probes[index].read_bytes()) == image['sha256']
                    prefix = directory/(suite['pkg']+'-'+suite['bench']+'.callgrind')
                    remaining = int(deadline - time.monotonic())
                    assert remaining > 0, 'campaign deadline; preserve completed original windows'
                    checkpoint(out, manifest, 'activeGuest', {'role': role, 'repetition': repetition,
                        'suite': [suite['pkg'], suite['bench']], 'argv0': str(probes[index]),
                        'imageSha256': image['sha256'], 'status': str(prefix)+'.status.json'})
                    # Original argv0, environment, suite order, samples and whole process lifecycle.
                    recorded(directory, prefix.name, ['valgrind', '--tool=callgrind', '--instr-atstart=no',
                        '--cache-sim=no', '--branch-sim=no', '--callgrind-out-file='+str(prefix),
                        '--error-exitcode=97', str(probes[index])], cwd=root,
                        env=plan['guestEnvironment'], timeout=min(1800, remaining))
                    assert sha(probes[index].read_bytes()) == image['sha256']
            command(role+'-original-assemble', ['node', str(here/'oracle.mjs'), 'assemble', str(root), str(measured)])
            command(role+'-original-ceilings', ['node', str(root/'tools/benchmarks/scripts/instruction-counts.mjs'),
                    '--check', '--measurement', str(measured/'measurement.json')], cwd=root, allow_judge_failure=True)
            for index, probe in enumerate(probes):
                assert probe.is_symlink() and probe.resolve() == built[role][index]['image']
                probe.unlink()
            probe_dir.rmdir()
        a, b = [json.loads((out/role/'measurement.json').read_text()) for role in ['base', 'head']]
        assert a['methodology'] == b['methodology']
        deltas = []
        for identity in sorted(plans['base']['registry']):
            old, new = a['runs'][0][identity], b['runs'][0][identity]
            assert {k: v for k, v in old.items() if k != 'instructions'} == {k: v for k, v in new.items() if k != 'instructions'}
            deltas.append({'id': identity, 'base': old['instructions'], 'head': new['instructions'],
                           'delta': new['instructions']-old['instructions']})
        atomic_json(out/'comparison.unqualified.json', {'source': sources, 'rows': deltas,
                    'positive': [r for r in deltas if r['delta'] > 0],
                    'negativeOriginalJudges': manifest.get('negativeOriginalJudges', [])})
    guarded(campaign, finish)
    comparison = json.loads((out/'comparison.unqualified.json').read_text())
    (out/'comparison.unqualified.json').rename(out/'comparison.json')
    manifest['acceptance'] = 'HOLD' if comparison['positive'] or comparison['negativeOriginalJudges'] else 'no-observed-instruction-increase'
    manifest['state'] = 'complete-final-custody-verified'
    save()
    if manifest['acceptance'] == 'HOLD':
        raise SystemExit(1)


if __name__ == '__main__':
    main()
