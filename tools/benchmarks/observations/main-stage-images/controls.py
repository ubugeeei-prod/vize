#!/usr/bin/env python3
"""Small pure controls of the production custody/JSON/flags helpers. No builds."""
import copy
import json
from pathlib import Path
import struct
import tempfile
from unittest.mock import patch

import run
import cargo_tap


def main():
    results = []

    def accepts(name, function):
        function()
        results.append({'control': name, 'result': 'accepted'})

    def rejects(name, function):
        try:
            function()
        except (AssertionError, KeyError, FileNotFoundError, ValueError):
            results.append({'control': name, 'result': 'rejected'})
        else:
            raise AssertionError('negative control accepted: ' + name)

    accepts('unique-json', lambda: run.need(run.unique_json('{"a":1}') == {'a': 1}, 'JSON'))
    def mock_cargo(argv, **options):
        run.need(argv == ['cargo', '+1.100.0', 'bench', '--no-run'], 'Cargo argv0/options changed')
        run.need(options['executable'] == '/original/bin/cargo' and options['env'] == {'PATH': '/original/bin'}, 'real Cargo/PATH changed')
        run.need(options['stdout'] == 'stdout-sink' and options['stderr'] == 'stderr-sink', 'Cargo transport changed')
        return 'mock-child-only'
    with patch.object(cargo_tap.subprocess, 'run', mock_cargo):
        accepts('original-real-cargo-argv0-path-transport', lambda: run.need(
            cargo_tap.invoke_cargo('/original/bin/cargo', ['+1.100.0', 'bench', '--no-run'],
                {'PATH': '/original/bin'}, 'stdout-sink', 'stderr-sink') == 'mock-child-only', 'Cargo proxy'))
    rejects('duplicate-json', lambda: run.unique_json('{"a":1,"a":2}'))
    rejects('nonfinite-json', lambda: run.unique_json('{"a":NaN}'))
    env = {'RUSTUP_TOOLCHAIN': '1.100.0'}
    accepts('original-build-overrides', lambda: run.clean_environment(env))
    for key in ['CARGO_PROFILE_CI_OPT_LTO', 'CARGO_BUILD_TARGET', 'CARGO_TARGET_DIR',
                'CARGO_ENCODED_RUSTFLAGS', 'RUSTFLAGS', 'RUSTC_WRAPPER',
                'RUSTC_WORKSPACE_WRAPPER', 'CARGO_TERM_VERBOSE', 'CARGO_INCREMENTAL', 'VIZE_INSTRUCTION_REBUILD',
                'CC', 'CXX', 'CFLAGS', 'CXXFLAGS', 'CPPFLAGS', 'LDFLAGS', 'AR', 'RANLIB',
                'CC_x86_64_unknown_linux_gnu', 'CFLAGS_x86_64-unknown-linux-gnu', 'TARGET_AR',
                'HOST_CXXFLAGS', 'LD_PRELOAD', 'LD_LIBRARY_PATH', 'CRATE_CC_NO_DEFAULTS']:
        rejects('unexpected-env-' + key, lambda key=key: run.clean_environment({**env, key: 'foreign'}))
    rejects('changed-source-clock', lambda: run.clean_environment({**env, 'SOURCE_DATE_EPOCH': '1'}))
    rejects('wrong-toolchain', lambda: run.clean_environment({'RUSTUP_TOOLCHAIN': 'stable'}))
    rejects('foreign-cargo-home', lambda: run.clean_environment({**env, 'CARGO_HOME': '/foreign'}))
    with tempfile.TemporaryDirectory(prefix='main-stage-pure-controls-') as directory:
        directory = Path(directory).resolve()
        target = directory / 'target'
        # Match Cargo100's build-script-out layout; no guessed deps directory.
        executable = target / 'ci-opt/build/vize_l1_to_l2/abc123/out/davinci_storage-abc123'
        executable.parent.mkdir(parents=True)
        header = bytearray(64)
        header[:7] = b'\x7fELF\x02\x01\x01'
        struct.pack_into('<HH', header, 16, 3, 62)
        executable.write_bytes(header)
        entry = {'pkg': 'vize_l1_to_l2', 'bench': 'davinci_storage',
                 'source': str(run.ROOT / 'davinci/vize_l1_to_l2/benches/davinci_storage.rs')}
        package = {'name': entry['pkg'], 'id': 'path+file://' + str(run.ROOT / 'davinci/vize_l1_to_l2') + '#1.0.0',
            'manifest_path': str(run.ROOT / 'davinci/vize_l1_to_l2/Cargo.toml'),
            'source': None, 'features': {'retained-tsrx': []}, 'targets': [{
                'name': entry['bench'], 'src_path': entry['source'], 'edition': '2024',
                'kind': ['bench'], 'crate_types': ['bin'], 'test': False, 'doctest': False, 'doc': False}]}
        metadata = {'packages': [package], 'workspace_members': [package['id']]}
        row = {'reason': 'compiler-artifact', 'package_id': package['id'],
            'manifest_path': package['manifest_path'], 'target': package['targets'][0],
            'profile': {'opt_level': '3', 'debuginfo': 0, 'debug_assertions': False,
                        'overflow_checks': False, 'test': False},
            'fresh': False, 'features': ['retained-tsrx'], 'executable': str(executable),
            'filenames': [str(executable)]}
        accepts('actual-build-out-artifact', lambda: run.validate_artifact(row, entry, metadata, target))

        def altered_row(name, mutate):
            value = copy.deepcopy(row)
            mutate(value)
            rejects(name, lambda: run.validate_artifact(value, entry, metadata, target))

        altered_row('stale-artifact', lambda r: r.update(fresh=True))
        altered_row('foreign-package', lambda r: r.update(package_id='registry+foreign'))
        altered_row('foreign-manifest', lambda r: r.update(manifest_path='/foreign/Cargo.toml'))
        altered_row('foreign-target', lambda r: r['target'].update(src_path='/foreign/bench.rs'))
        altered_row('wrong-target-kind', lambda r: r['target'].update(kind=['example']))
        altered_row('wrong-target-edition', lambda r: r['target'].update(edition='2021'))
        altered_row('wrong-profile-opt', lambda r: r['profile'].update(opt_level='0'))
        altered_row('wrong-profile-overflow', lambda r: r['profile'].update(overflow_checks=True))
        altered_row('missing-profile-field', lambda r: r['profile'].pop('test'))
        altered_row('unknown-feature', lambda r: r.update(features=['foreign']))
        altered_row('duplicate-feature', lambda r: r.update(features=['retained-tsrx', 'retained-tsrx']))
        altered_row('foreign-image', lambda r: r.update(executable='/bin/echo'))
        altered_row('missing-image', lambda r: r.update(executable=str(executable) + 'dead'))
        altered_row('image-not-in-filenames', lambda r: r.update(filenames=[]))
        for name, mutate in [('registry-source', lambda p: p.update(source='registry+foreign')),
                             ('not-workspace-member', lambda p: None)]:
            meta = copy.deepcopy(metadata)
            mutate(meta['packages'][0])
            if name == 'not-workspace-member':
                meta['workspace_members'] = []
            rejects(name, lambda meta=meta: run.validate_artifact(row, entry, meta, target))
        bad_header = bytearray(header)
        bad_header[4] = 1
        executable.write_bytes(bad_header)
        rejects('ELF32-cannot-claim-x64', lambda: run.validate_artifact(row, entry, metadata, target))
        executable.write_bytes(header)
        command = ('Running `/toolchain/bin/rustc --crate-name davinci_storage --edition=2024 '
            'davinci/vize_l1_to_l2/benches/davinci_storage.rs -C opt-level=3 -C lto=thin '
            '-C codegen-units=16 -C target-cpu=x86-64 -C linker=clang -C strip=debuginfo --cfg \'feature="retained-tsrx"\'`')
        accepts('actual-rustc-flags-features', lambda: run.compiler_line(command.encode(), entry, row))
        rejects('different-physical-rustc', lambda: run.compiler_line(command.encode(), entry, row, '/foreign/bin/rustc'))
        accepts('compact-codegen-options', lambda: run.compiler_line(command.replace('-C ', '-C').encode(), entry, row))
        for name, text in [('wrong-cpu', command.replace('target-cpu=x86-64', 'target-cpu=native')),
                           ('wrong-lto', command.replace('lto=thin', 'lto=fat')),
                           ('compiler-wrapper', command.replace('/toolchain/bin/rustc', '/foreign/wrapper rustc')),
                           ('different-features', command.replace('retained-tsrx', 'foreign')),
                           ('unexpected-test-harness', command.replace(' --edition', ' --test --edition')),
                           ('wrong-strip', command.replace('strip=debuginfo', 'strip=symbols')),
                           ('enabled-overflow', command.replace(' --cfg', ' -Coverflow-checks=on --cfg')),
                           ('enabled-debug-assertions', command.replace(' --cfg', ' -Cdebug-assertions=yes --cfg')),
                           ('enabled-debuginfo', command.replace(' --cfg', ' -Cdebuginfo=2 --cfg')),
                           ('foreign-link-arg', command.replace(' --cfg', ' -Clink-arg=--ld-path=/foreign --cfg')),
                           ('duplicate-codegen', command.replace(' --cfg', ' -Ctarget-cpu=x86-64 --cfg')),
                           ('missing-compiler-command', ''), ('duplicate-compiler-command', command + '\n' + command)]:
            rejects(name, lambda text=text: run.compiler_line(text.encode(), entry, row))
        # The real early-retention helper must preserve the selected physical
        # image even if another suite is missing and later validation fails.
        entries = [{'pkg': 'absent', 'bench': 'missing', 'source': '/absent'} for _ in range(13)]
        entries[10] = entry
        evidence = directory / 'evidence'
        evidence.mkdir()
        context = {'inventory': {'suites': entries}, 'target': str(target),
                   'evidence': str(evidence), 'metadata': metadata}
        raw = (json.dumps(row) + '\n' + json.dumps({'reason': 'build-finished', 'success': True}) + '\n').encode()
        rejects('later-artifact-failure', lambda: run.retain_artifacts(context, 'stage', raw, command.encode()))
        saved = run.unique_json((evidence / 'selected-image.json').read_bytes())
        accepts('physical-retained-before-later-guard', lambda: run.need(
            (evidence / 'selected-stage.elf').read_bytes() == bytes(header) and
            saved['artifactVerified'] is False, 'early evidence not retained/unverified'))

        # Exercise the real source snapshot helper with immutable fake Git bytes;
        # only the transport is mocked. Missing/changed physical/saved files must
        # fail independently of compiler or image helpers.
        root = directory / 'source'
        root.mkdir()
        source_file = root / 'owner.rs'
        source_file.write_bytes(b'fn original() {}\n')
        snapshot_out = directory / 'snapshots'
        snapshot_out.mkdir()
        source, tree = 'a' * 40, 'b' * 40

        def fake_git(root, *args):
            values = {('rev-parse', 'HEAD'): source.encode() + b'\n',
                ('rev-parse', 'HEAD^{tree}'): tree.encode() + b'\n',
                ('status', '--porcelain', '--untracked-files=all'): b'',
                ('ls-tree', '-r', '--full-tree', source): b'100644 blob ccc\towner.rs\n',
                ('ls-tree', '-r', '--name-only', source): b'owner.rs\n',
                ('show', source + ':owner.rs'): b'fn original() {}\n',
                ('rev-parse', source + ':owner.rs'): b'c' * 40 + b'\n'}
            return values[args]

        with patch.object(run, 'git', fake_git):
            accepts('actual-source-snapshot', lambda: run.snapshot(root, source, tree, ['owner.rs'], snapshot_out, 'before'))
            rejects('wrong-source-head', lambda: run.snapshot(root, 'd' * 40, tree, ['owner.rs'], snapshot_out, 'after'))
            source_file.write_bytes(b'fn altered() {}\n')
            rejects('changed-physical-source', lambda: run.snapshot(root, source, tree, ['owner.rs'], snapshot_out, 'after'))
            source_file.unlink()
            rejects('missing-physical-source', lambda: run.snapshot(root, source, tree, ['owner.rs'], snapshot_out, 'after'))
            source_file.write_bytes(b'fn original() {}\n')
            (snapshot_out / 'sources/owner.rs').write_bytes(b'changed saved snapshot')
            rejects('changed-saved-source', lambda: run.snapshot(root, source, tree, ['owner.rs'], snapshot_out, 'after'))
            accepts('actual-source-absence', lambda: run.guard_absences(root, source, ['new.rs']))
            (root / 'new.rs').write_text('ignored but materialized')
            rejects('materialized-base-absence', lambda: run.guard_absences(root, source, ['new.rs']))
            (root / 'new.rs').unlink()
            (root / 'new.rs').symlink_to(root / 'not-present')
            rejects('broken-link-base-absence', lambda: run.guard_absences(root, source, ['new.rs']))

    def fail():
        raise FileNotFoundError('missing final custody evidence')

    partial = {'campaignComplete': False}
    run.finish(partial, 'original parser failure', [('source', fail), ('image', fail)])
    accepts('finally-keeps-original-and-all-errors', lambda: run.need(
        partial['primaryFailure'] == 'original parser failure' and len(partial['custodyFailures']) == 2 and
        partial['afterStatus'] == 'custody-failed' and not partial['finalCustodyVerified'], 'finally masking'))
    partial = {'campaignComplete': False}
    run.finish(partial, 'original build failure', [('source', lambda: True)])
    accepts('partial-never-green', lambda: run.need(partial['afterStatus'] == 'incomplete' and
        not partial['finalCustodyVerified'] and not partial['performanceQualified'], 'partial green'))
    complete = {'campaignComplete': True, 'gateFailures': [{'gate': '104-ceilings', 'actual': 8961}]}
    run.finish(complete, None, [('source', lambda: True)])
    accepts('complete-negative-custody-retains-failure', lambda: run.need(
        complete['finalCustodyVerified'] and complete['campaignComplete'] and complete['gateFailures'] and
        not complete['performanceQualified'], 'negative evidence discarded'))
    complete = {'campaignComplete': True}
    run.finish(complete, None, [('stale-image', fail)])
    accepts('complete-custody-failure-red', lambda: run.need(complete['afterStatus'] == 'custody-failed' and
        not complete['finalCustodyVerified'], 'custody failed green'))
    context = {'GITHUB_RUN_ID': '123', 'GITHUB_RUN_ATTEMPT': '1', 'side': 'main'}
    before = {'context': context, 'mode': 'main', 'source': run.MAIN, 'tree': run.MAIN_TREE, 'errors': []}
    completed = {'context': context, 'mode': 'main', 'source': run.MAIN, 'tree': run.MAIN_TREE,
                 'campaignComplete': True, 'finalCustodyVerified': True, 'gateFailures': []}
    accepts('current-workflow-completion', lambda: run.verify_workflow_campaign(before, completed, context, 'success'))
    for name, mutate in [('stale-run-report', lambda x: x['context'].update(GITHUB_RUN_ID='122')),
                         ('stale-attempt-report', lambda x: x['context'].update(GITHUB_RUN_ATTEMPT='2')),
                         ('foreign-source-report', lambda x: x.update(source=run.CANDIDATE)),
                         ('foreign-side-report', lambda x: x.update(mode='candidate-image')),
                         ('partial-workflow-report', lambda x: x.update(campaignComplete=False)),
                         ('unverified-workflow-report', lambda x: x.update(finalCustodyVerified=False))]:
        altered = copy.deepcopy(completed)
        mutate(altered)
        rejects(name, lambda altered=altered: run.verify_workflow_campaign(before, altered, context, 'success'))
    rejects('unaccounted-step-failure', lambda: run.verify_workflow_campaign(before, completed, context, 'failure'))
    negative = {**completed, 'gateFailures': [{'gate': 'original-ceiling'}]}
    accepts('complete-negative-workflow-custody', lambda: run.verify_workflow_campaign(before, negative, context, 'failure'))
    print(json.dumps({'controls': len(results), 'nativeProducerExecutions': 0, 'results': results}, indent=2))


if __name__ == '__main__':
    main()
