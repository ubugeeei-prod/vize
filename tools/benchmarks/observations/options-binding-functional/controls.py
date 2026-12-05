"""Controller-only refusal and actual parent-SIGKILL controls; no native execution."""
import copy
import contextlib
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import struct
import tempfile
import time


def refuse(routine):
    try:
        routine()
    except (AssertionError, FileNotFoundError):
        return
    raise AssertionError('invalid controller input admitted')


def repository(root):
    root.mkdir()
    (root / 'nested').mkdir()
    (root / 'nested' / 'authored.txt').write_text('fixed authored bytes\n')
    (root / 'Cargo.lock').write_text('lock-only fake repository; no Cargo invocation\n')
    for args in [
        ['init', '-q'], ['add', '.'],
        ['-c', 'user.name=Functional controller control', '-c', 'user.email=control@example.invalid', 'commit', '-qm', 'fixture'],
    ]:
        subprocess.run(['git', '-C', str(root), *args], check=True, capture_output=True)
    return subprocess.check_output(['git', '-C', str(root), 'rev-parse', 'HEAD']).decode().strip()


def kill_child(f, root, out):
    out.mkdir()
    manifest = {'repositoriesBefore': {}, 'archives': {}, 'custodyAfter': {'state': 'not-reached'}, 'scope': 'Python-only parent-kill control; not native observation'}
    f.atomic(out / 'manifest.json', manifest)
    records = []
    command = lambda label, argv, **kw: f.custody.recorded(out / 'raw', label, [str(a) for a in argv], **kw)
    roles = [(role, root / role, f.custody.git(root / role, 'rev-parse', 'HEAD').decode().strip(), False, ['.']) for role in ['driver', 'source']]
    f.prepare_repositories(roles, out, manifest, records, command)
    manifest['configurationsBefore'] = {str(root / 'source'): f.custody.config_files(root / 'source')}
    manifest['toolchain'] = {'control': 'Python only; deliberately not Rust/Cargo'}
    manifest['activeBuild'] = {'label': 'first-build-control', 'nativeInvocations': 0}
    f.atomic(out / 'manifest.json', manifest)
    # The exact production recorder receives a harmless stand-in first build.
    command('first-build-control', [sys.executable, '-c', 'import os,time;print("streamed-before-kill",flush=True);os.fsync(1);time.sleep(120)'], timeout=150)
    raise AssertionError('parent-kill control unexpectedly completed')


def parent_kill(f, root):
    for role in ['driver', 'source']:
        repository(root / role)
    out = root / 'partial'
    with (root / 'parent.stdout').open('wb') as stdout, (root / 'parent.stderr').open('wb') as stderr:
        parent = subprocess.Popen([sys.executable, '-B', str(f.HERE / 'functional.py'), '--kill-control-child', str(root), str(out)], stdout=stdout, stderr=stderr)
        child_pid = None
        try:
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline:
                assert parent.poll() is None, 'control parent failed before first build'
                status = out / 'raw' / 'first-build-control.status.json'
                stream = out / 'raw' / 'first-build-control.stdout'
                if status.exists() and stream.exists():
                    receipt = json.loads(status.read_text())
                    if receipt['state'] == 'started' and b'streamed-before-kill' in stream.read_bytes():
                        child_pid = receipt['pid']
                        break
                time.sleep(0.02)
            assert child_pid is not None, 'first build was never started'
            parent.kill()
            assert parent.wait(timeout=5) == -signal.SIGKILL
            manifest = json.loads((out / 'manifest.json').read_text())
            assert set(manifest['repositoriesBefore']) == set(manifest['archives']) == {'driver', 'source'}
            assert 'configurationsBefore' in manifest and 'toolchain' in manifest
            assert manifest['custodyAfter'] == {'state': 'not-reached'}
            assert not (out / 'summary.json').exists() and not (out / 'custody-after.json').exists()
            assert json.loads(status.read_text())['state'] == 'started'
            for role, archive in manifest['archives'].items():
                assert f.sha((out / ('original-' + role + '.tar.gz')).read_bytes()) == archive['sha256']
            print('actual parent-SIGKILL during first Python build: both before receipts/archives/config/toolchain/raw stream survive; no completion')
        finally:
            if parent.poll() is None:
                parent.kill()
                parent.wait(timeout=5)
            if child_pid is not None:
                try: os.killpg(child_pid, signal.SIGTERM)
                except ProcessLookupError: pass


def run(f):
    requested = os.environ.get('VIZE_OPTIONS_FUNCTIONAL_CONTROL_OUTPUT')
    retained = Path(requested).resolve() if requested else Path(tempfile.mkdtemp(prefix='options-functional-controller-'))
    if requested:
        assert not retained.exists(), 'refusing reused controller control output'
        retained.mkdir(parents=True)
    with contextlib.nullcontext(str(retained)) as temporary:
        root = Path(temporary)
        source, target = root / 'source', root / 'target'
        source.mkdir(); target.mkdir()
        binary = target / 'fake-binary'
        header = bytearray(64); header[:7] = b'\x7fELF\x02\x01\x01'; struct.pack_into('<HHI', header, 16, 3, 62, 1)
        binary.write_bytes(header)  # Header predicate only; never executed or called a real image.
        artifact = {'reason': 'compiler-artifact', 'manifest_path': str(source / 'pkg' / 'Cargo.toml'), 'package_id': 'path+file://' + str(source / 'pkg') + '#1.0', 'features': ['default', 'native'], 'target': {'name': 'owned', 'kind': ['test'], 'src_path': str(source/'pkg'/'tests'/'owned.rs')}, 'profile': {'opt_level': '3', 'debuginfo': 0, 'test': True, 'debug_assertions': False, 'overflow_checks': False}, 'executable': str(binary), 'fresh': False}
        end = {'reason': 'build-finished', 'success': True}
        assert f.executable([artifact, end], source, target, 'owned', 'test', 'pkg')[0] == binary
        binary.write_bytes(b'not an ELF')
        refuse(lambda: f.executable([artifact, end], source, target, 'owned', 'test', 'pkg'))
        binary.write_bytes(header)
        outside_dir = root/'external';outside_dir.mkdir()
        (outside_dir/'image').write_bytes(header)
        (target/'escaped').symlink_to(outside_dir,target_is_directory=True)
        escaped = copy.deepcopy(artifact); escaped['executable'] = str(target/'escaped'/'image')
        refuse(lambda: f.executable([escaped,end],source,target,'owned','test','pkg'))

        changes = [
            ('manifest_path', str(root / 'foreign' / 'Cargo.toml')),
            ('package_id', 'registry+https://example.invalid/pkg#1.0'),
            ('fresh', True), ('executable', str(root / 'outside')), ('features', ['default', 'native', 'legacy']),
        ]
        for key, value in changes:
            changed = copy.deepcopy(artifact); changed[key] = value
            refuse(lambda: f.executable([changed, end], source, target, 'owned', 'test', 'pkg'))
        for key, value in [('opt_level','0'),('debuginfo',2),('test',False),('debug_assertions',True),('overflow_checks',True)]:
            changed = copy.deepcopy(artifact); changed['profile'][key] = value
            refuse(lambda: f.executable([changed, end], source, target, 'owned', 'test', 'pkg'))
        refuse(lambda: f.executable([artifact, {'reason':'build-finished','success':False}],source,target,'owned','test','pkg'))
        refuse(lambda: f.executable([artifact, artifact, end],source,target,'owned','test','pkg'))
        refuse(lambda: f.executable([artifact,end],source,target,'wrong','test','pkg'))
        print('15 Cargo artifact/profile/features/freshness/path/ELF refusal controls passed')
        assert f.local_packages([artifact], source, ['.'])
        foreign_local = copy.deepcopy(artifact)
        foreign_local['manifest_path'] = str(root/'foreign'/'Cargo.toml')
        foreign_local['package_id'] = 'path+file://' + str(root/'foreign') + '#1.0'
        refuse(lambda: f.local_packages([foreign_local], source, ['.']))
        refuse(lambda: f.local_packages([artifact], source, ['unrelated']))
        for left, right in [(False, 0), (True, 1), (1, 1.0)]:
            refuse(lambda: f.exact_json({'nested':[left]}, {'nested':[right]}))
        print('foreign local dependency/source closure plus three type-changing JSON refusal controls passed')
        for key in ['CARGO_BUILD_RUSTFLAGS','CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS','CARGO_PROFILE_CI_OPT_CODEGEN_UNITS','RUSTC_WRAPPER','NODE_OPTIONS','INSTA_UPDATE']:
            assert f.inherited_overrides({key:'unexpected'}) == {key:'unexpected'}
        assert f.inherited_overrides({'CARGO_BUILD_JOBS':'2','PATH':'ordinary'}) == {}
        print('six compiler/Node/golden override refusal controls plus build-jobs allowance passed')


        provider = root/'provider'; provider.mkdir()
        module = provider/'vue.js'; module.write_text('frozen provider module')
        assert f.selected_provider(module.as_uri(), provider)['path'] == str(module)
        foreign = root/'foreign-vue.js';foreign.write_bytes(module.read_bytes())
        refuse(lambda: f.selected_provider(foreign.as_uri(), provider))
        refuse(lambda: f.selected_provider('https://example.invalid/vue.js', provider))
        refuse(lambda: f.selected_provider((provider/'missing.js').as_uri(), provider))
        print('three foreign/missing provider refusal controls passed')

        proof = root / 'proof'; proof.mkdir()
        commit = repository(proof / 'repo')
        out = proof / 'out'; out.mkdir()
        manifest = {'repositoriesBefore': {}, 'archives': {}}
        records = []
        command = lambda label, argv, **kw: f.custody.recorded(out/'raw',label,[str(a) for a in argv],**kw)
        f.prepare_repositories([('source',proof/'repo',commit,False,['.'])],out,manifest,records,command)
        f.finalize(out,manifest,records,{},None)
        authored = proof / 'repo' / 'nested' / 'authored.txt'
        saved = authored.read_bytes(); authored.write_text('changed source\n')
        refuse(lambda: f.finalize(out,manifest,records,{},RuntimeError('failed build')))
        after = json.loads((out/'custody-after.json').read_text())
        assert after['campaignFailure']['message']=='failed build' and after['errors']
        authored.write_bytes(saved)
        retained = out / 'retained'; retained.write_bytes(binary.read_bytes())
        binaries = {'owned':{'path':binary,'retained':retained,'beforeSha256':f.sha(binary.read_bytes())}}
        retained.write_bytes(b'changed retained image')
        refuse(lambda: f.finalize(out,manifest,records,binaries,None))
        assert json.loads((out/'custody-after.json').read_text())['errors']
        retained.write_bytes(binary.read_bytes()); binary.unlink()
        refuse(lambda: f.finalize(out,manifest,records,binaries,None))
        nested = proof/'repo'/'nested'
        refuse(lambda: f.prepare_repositories([('source',nested,commit,False,['.'])],out,manifest,[],command))
        print('source-change, retained-image-change, missing-image, nested-root and failure-finally controls passed')
        raw = root/'recorder'
        try:
            f.custody.recorded(raw,'timeout',[sys.executable,'-c','import time;print("before-timeout",flush=True);time.sleep(10)'],timeout=0.1)
        except subprocess.TimeoutExpired: pass
        else: raise AssertionError('timed-out command admitted')
        assert json.loads((raw/'timeout.status.json').read_text())['state']=='timed-out'
        assert b'before-timeout' in (raw/'timeout.stdout').read_bytes()
        try: f.custody.recorded(raw,'failed-start',[str(root/'missing-command')])
        except FileNotFoundError: pass
        else: raise AssertionError('missing command admitted')
        assert json.loads((raw/'failed-start.status.json').read_text())['state']=='failed-start'
        partial = root/'kill';partial.mkdir();parent_kill(f,partial)
        runtime_pair_controls(f, root)
        print('actual timeout and failed-start raw receipts preserved; controls retained at', root)


def runtime_pair_controls(f, root):
    corrected = (f.HERE/'runtime.mjs').read_text()
    assert f.sha(f.bridge.original_runtime(corrected).encode()) == f.bridge.ORIGINAL_RUNTIME_SHA
    reference = (f.HERE/'runtime-reference.mjs.txt').read_text()
    assert f.sha(reference.encode()) == f.bridge.REFERENCE_RUNTIME_SHA
    injected = f.bridge.inject_capture(reference)
    restored = injected
    for insertion in [f.bridge.CAPTURE_SETUP+'\n', f.bridge.CAPTURE_PAIR+'\n', f.bridge.CAPTURE_FINISH]:
        assert restored.count(insertion)==1
        restored = restored.replace(insertion,'',1)
    assert restored == reference
    for anchor in ['const require = createRequire(', '    assert.deepEqual(\n      original.tree,', 'process.stdout.write(JSON.stringify({ vueVersion:']:
        refuse(lambda:f.bridge.inject_capture(reference.replace(anchor,'changed anchor',1)))
        refuse(lambda:f.bridge.inject_capture(reference+anchor))
    refuse(lambda:f.bridge.inject_capture(injected))
    # Finalizer guards use plain byte files; they are never executed or called Node/parser binaries.
    node_guard=root/'node-byte-guard';node_guard.write_bytes(b'node guard predicate only')
    parser_guard=root/'parser-byte-guard';parser_guard.write_bytes(b'parser guard predicate only')
    package_guard=root/'parser-package-guard';package_guard.write_bytes(b'package guard predicate only')
    proof={'typedRuntimeErasure':{'nodeExecutable':str(node_guard),'nodeExecutableSha256':f.sha(node_guard.read_bytes()),'parser':{'executable':{'path':str(parser_guard),'sha256':f.sha(parser_guard.read_bytes())},'manifest':{'path':str(package_guard),'sha256':f.sha(package_guard.read_bytes())}}}}
    f.bridge.verify_inputs(proof)
    for guarded in [node_guard,parser_guard,package_guard]:
        saved=guarded.read_bytes();guarded.write_bytes(b'changed guard input')
        refuse(lambda:f.bridge.verify_inputs(proof));guarded.write_bytes(saved)
    print('seven typed capture-anchor and three actual changed-file finalizer refusals passed; no Node24 producer claim')
    tree = {'tag':'root','text':None,'props':{},'children':[]}
    spec = {'cases':[{'id':'authored-control','vueTree':tree}]}
    observation = {'tree':tree,'data':['object',[]],'props':['object',[]],'proxyValue':['undefined'],'warnings':[]}
    pairs = [{'type':'pair','id':'authored-control','context':context,'expected':tree,'original':observation,'compiled':observation} for context in ['root','child']]
    rows = [{'type':'started','expectedPairs':2},*pairs,{'type':'complete','pairs':2}]
    report = {'results':[{key:pair[key] for key in ['id','context','original','compiled']} for pair in pairs]}
    path = root/'pairs.jsonl'
    def write(value):path.write_text(''.join(json.dumps(row)+'\n' for row in value))
    write(rows)
    assert f.bridge.validate_pairs(path,report,spec,f.exact_json)==2
    bad = []
    bad.append(rows[:-1])
    bad.append([*rows[:-2],rows[-1]])
    changed=copy.deepcopy(rows);changed[1]['compiled']['warnings']=['changed warning'];bad.append(changed)
    changed=copy.deepcopy(rows);changed[1]['expected']['text']='changed expected';bad.append(changed)
    changed=copy.deepcopy(rows);changed[2]['context']='root';bad.append(changed)
    changed=copy.deepcopy(rows);changed[1]['original']['extra']='unexpected field';bad.append(changed)
    for variant in bad:
        write(variant)
        refuse(lambda:f.bridge.validate_pairs(path,report,spec,f.exact_json))
    write(rows)
    # Execute the exact capture setup used by the corrected observer, without
    # loading Vue, candidate packets or any Vize executable.
    raw=root/'pair-durability';raw.mkdir()
    capture=raw/'before-assert.jsonl'
    setup='import fs from "node:fs";import assert from "node:assert/strict";const spec={cases:[{}]};'+f.bridge.CAPTURE_SETUP
    script=setup+'\ncapture('+json.dumps(pairs[0])+');\nassert.deepEqual("actual mismatch","expected");'
    env={**os.environ,'VIZE_OPTIONS_BINDING_PAIR_CAPTURE':str(capture)}
    try:f.custody.recorded(raw,'failing-assert',['node','--input-type=module','-e',script],env=env,timeout=10)
    except AssertionError:pass
    else:raise AssertionError('actual Node mismatch did not fail')
    retained=[json.loads(line) for line in capture.read_text().splitlines()]
    assert retained==[{'type':'started','expectedPairs':2},pairs[0]]
    assert json.loads((raw/'failing-assert.status.json').read_text())['returncode']==1
    killed=raw/'before-kill.jsonl'
    script=setup+'\ncapture('+json.dumps(pairs[0])+');\nprocess.stdout.write("pair-durable\\n");setInterval(()=>{},1000);'
    with (raw/'killed.stdout').open('wb') as stdout,(raw/'killed.stderr').open('wb') as stderr:
        child=subprocess.Popen(['node','--input-type=module','-e',script],env={**env,'VIZE_OPTIONS_BINDING_PAIR_CAPTURE':str(killed)},stdout=stdout,stderr=stderr)
        try:
            deadline=time.monotonic()+10
            while time.monotonic()<deadline:
                assert child.poll() is None
                if killed.exists() and b'pair-durable' in (raw/'killed.stdout').read_bytes():break
                time.sleep(0.02)
            else:raise AssertionError('capture not reached before kill')
            child.kill();assert child.wait(timeout=5)==-signal.SIGKILL
        finally:
            if child.poll() is None:child.kill();child.wait(timeout=5)
    assert [json.loads(line) for line in killed.read_text().splitlines()]==retained
    f.atomic(raw/'killed.status.json',{'returncode':-signal.SIGKILL,'scope':'harmless Node capture setup only; no candidate/Vue loaded','completeMarker':False})
    print('six pair mutation/missing controls plus actual before-assert and SIGKILL capture durability passed')
