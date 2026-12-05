"""Synthetic production-guard controls; never execute a producer or request Actions."""
import copy
import json
from pathlib import Path
import tempfile
import warnings
import zipfile
from bindings import (BASE, BOUNDARIES, HEAD, PRIMARY, REPO, TREE, artifact_binding, final_gate,
                      finish, image_binding, native_boundary, safe_zip, sha)
from custody import Campaign

def self_test():
    count = 0
    def rejects(operation, exceptions=(AssertionError, KeyError, ValueError, FileNotFoundError)):
        nonlocal count
        try: operation()
        except exceptions:
            count += 1
            return
        raise AssertionError('invalid diagnostic evidence admitted')
    artifact = {'id': PRIMARY['id'], 'expired': False, 'size_in_bytes': PRIMARY['bytes'], 'digest': 'sha256:' + PRIMARY['digest'],
        'url': f'https://api.github.com/repos/{REPO}/actions/artifacts/{PRIMARY["id"]}',
        'archive_download_url': f'https://api.github.com/repos/{REPO}/actions/artifacts/{PRIMARY["id"]}/zip',
        'workflow_run': {'id': PRIMARY['run'], 'head_sha': HEAD, 'repository_id': 1123610216, 'head_repository_id': 1123610216}}
    run = {'id': PRIMARY['run'], 'head_sha': HEAD, 'run_attempt': 1, 'status': 'completed', 'path': '.github/workflows/08-rspack.yml',
        'event': 'pull_request', 'conclusion': 'failure', 'repository': {'full_name': REPO}, 'head_repository': {'full_name': REPO}}
    artifact_binding(artifact, run, PRIMARY)
    for field, value in [('id', 1), ('expired', True), ('digest', 'sha256:' + '0' * 64), ('size_in_bytes', 1)]:
        rejects(lambda field=field, value=value: artifact_binding({**artifact, field: value}, run, PRIMARY))
    for field, value in [('head_sha', BASE), ('run_attempt', 2), ('status', 'in_progress')]:
        rejects(lambda field=field, value=value: artifact_binding(artifact, {**run, field: value}, PRIMARY))
    present = '0000000000001000 0000000000000010 T vize_l4::lang::tsrx::compile\n'
    assert native_boundary(present, BOUNDARIES['compile'], 'head')['positiveExtent']
    for text in ['', present + present, present.replace('0010', '0000')]:
        assert native_boundary(text, BOUNDARIES['compile'], 'head')['guardUnproven']
        count += 1
    boundaries = [dict(native_boundary('0000000000001000 0000000000000010 T ' + name + '\n', name, side), assemblyBytesVerified=True) for side in ['base', 'head'] for name in BOUNDARIES.values()]
    final_gate([], boundaries)
    for changes in ['missing-definition', 'missing-assembly', 'positive-Ir']:
        rows = copy.deepcopy(boundaries)
        if changes == 'missing-definition':
            rows[6] = {**rows[6], 'positiveExtent': False, 'guardUnproven': True, 'matches': 0, 'address': None, 'size': None}
        if changes == 'missing-assembly': rows[0]['assemblyBytesVerified'] = False
        rejects(lambda rows=rows, changes=changes: final_gate([{'retained': 'positive'}] if changes == 'positive-Ir' else [], rows))
    with tempfile.TemporaryDirectory(prefix='e00-diagnostic-controls-') as temporary:
        root = Path(temporary)
        path = root / 'file'
        path.write_bytes(b'bound-file')
        Campaign.check_file(path, sha(b'bound-file'))
        rejects(lambda: Campaign.check_file(path, sha(b'stale')))
        rejects(lambda: Campaign.check_file(root / 'missing', sha(b'bound-file')))
        rejects(lambda: image_binding(b'foreign-image', (sha(b'foreign-image'), len(b'foreign-image'))))
        rejects(lambda: image_binding(b'changed', (sha(b'bound'), 5)))
        archive = root / 'synthetic.zip'
        for entries in [[('../traversal', b'x')], [('same', b'x'), ('same', b'y')], [('/absolute', b'x')], [('back\\slash', b'x')]]:
            with warnings.catch_warnings():
                warnings.simplefilter('ignore', UserWarning)
                with zipfile.ZipFile(archive, 'w') as bundle:
                    for name, value in entries: bundle.writestr(name, value)
            expected = {'bytes': archive.stat().st_size, 'digest': sha(archive.read_bytes())}
            rejects(lambda expected=expected: safe_zip(archive, expected))
        rejects(lambda: safe_zip(root / 'missing.zip', PRIMARY))
        rejects(lambda: safe_zip(archive, {**expected, 'digest': '0' * 64}))
        # Exercise actual final source/driver identity checks with a synthetic read-only transport.
        for failure in ['none', 'driver-head', 'driver-tree', 'driver-clean', 'source-head', 'source-tree', 'source-clean']:
            campaign = Campaign.__new__(Campaign)
            campaign.driver = root / 'observe.py'; campaign.driver_sha = 'd' * 40
            campaign.source = root; campaign.paths = {}; campaign.source_files = {}; campaign.manifest = {'captureComplete': True, 'driverTree': 'f' * 40}
            def command(label, args):
                value = campaign.driver_sha if label.endswith('-head') else campaign.manifest['driverTree'] if label.endswith('-tree') else ''
                if label == 'driver-control-' + failure.removeprefix('driver-'): value = 'wrong'
                return (value + '\n').encode()
            campaign.command = command
            def git(label, *args):
                value = HEAD if label.endswith('-head') else TREE if label.endswith('-tree') else ''
                if label == 'source-control-' + failure.removeprefix('source-'): value = 'wrong'
                return (value + '\n').encode()
            campaign.git = git
            errors = campaign.custody('control')
            assert bool(errors) is (failure != 'none'), 'stale source/driver accepted or valid source rejected'
            if failure != 'none': count += 1
    for mode in ['partial', 'custody', 'partial-and-custody', 'complete-negative']:
        manifest = {'captureComplete': True, 'campaignComplete': False, 'primaryFailure': None}
        saves = []
        def work():
            if mode.startswith('partial'): raise ValueError('primary-kept')
        try:
            finish(work, lambda: ['custody-kept'] if 'custody' in mode else [], manifest, lambda: saves.append(copy.deepcopy(manifest)))
        except ValueError as error: assert str(error) == 'primary-kept'
        except AssertionError: assert mode == 'custody'
        assert saves and manifest['finalCustodyAttempted'] is True and manifest['performanceQualified'] is False
        assert manifest['campaignComplete'] is (not mode.startswith('partial'))
        assert manifest['finalCustodyVerified'] is (mode == 'complete-negative')
        assert bool(manifest['primaryFailure']) is mode.startswith('partial')
        assert bool(manifest['custodyFailures']) is ('custody' in mode)
        assert manifest['afterStatus'] == ('custody-failed' if 'custody' in mode else 'incomplete' if mode.startswith('partial') else 'complete')
        count += 1
    print(f'{count} artifact/source/image/guard/finally negative controls passed; no producer execution')
