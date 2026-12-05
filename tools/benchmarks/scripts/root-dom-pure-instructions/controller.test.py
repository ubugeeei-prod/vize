"""Data/recipe/refusal and real recorder-kill controls; no Cargo/product run."""
import ast
import copy
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import signal
import subprocess
import sys
import tempfile
import time
import unittest
sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('pure_controller', HERE/'controller.py')
c = importlib.util.module_from_spec(spec); spec.loader.exec_module(c)
OUT = Path(os.environ['ROOT_PURE_CONTROL_OUT']) if 'ROOT_PURE_CONTROL_OUT' in os.environ else Path(tempfile.mkdtemp(prefix='vize-pure104-controls-'))
assert not OUT.exists() or not any(OUT.iterdir())
OUT.mkdir(exist_ok=True)


class Controls(unittest.TestCase):
    def test_reviewed_helper_bodies_are_exact(self):
        freeze = json.loads((HERE/'freeze.json').read_text())
        text = (HERE/'custody.py').read_text(); lines = text.splitlines(keepends=True)
        for name, digest in freeze['custodyHelperBodySha256'].items():
            node = next(n for n in ast.parse(text).body if isinstance(n, ast.FunctionDef) and n.name == name)
            body = ''.join(lines[node.lineno-1:node.end_lineno])
            self.assertEqual(hashlib.sha256(body.encode()).hexdigest(), digest)

    def test_original_cargo_argument_order_and_deduplication(self):
        suites = [{'pkg': 'first', 'bench': 'same'}, {'pkg': 'second', 'bench': 'same'},
                  {'pkg': 'first', 'bench': 'next'}]
        self.assertEqual(c.original_build_args(suites), ['+1.100.0', 'bench', '--locked', '--no-run',
            '--profile', 'ci-opt', '--features', 'davinci_harness/instruction-counts',
            '--message-format=json', '-p', 'first', '-p', 'second', '--bench', 'same', '--bench', 'next'])

    def test_native_runtime_witness_scope_retains_rust_build_and_embedded_inputs(self):
        for path in ['crates/a/src/lib.rs', 'davinci/a/src/values.json', 'crates/a/build.rs',
                     'vendor/a/helper.rs', 'third_party/a/helper.rs', 'Cargo.lock',
                     'crates/a/Cargo.toml', '.cargo/config.toml', 'npm/cli/schemas/vize.config.schema.json']:
            self.assertTrue(c.runtime_entry(path), path)
        for path in ['npm/builder/vite/src/style.ts', 'crates/a/tests/history.rs', 'docs/guide.md']:
            self.assertFalse(c.runtime_entry(path), path)

    def test_actual_cargo_and_elf_refusal_controls(self):
        root = OUT/'artifact-control'; root.mkdir()
        target = OUT/'artifact-target'; target.mkdir()
        suites, rows = [], []
        for index in range(13):
            package = root/f'crates/pkg{index}'; source = package/'benches/probe.rs'
            source.parent.mkdir(parents=True); source.write_text('// native source identity control\n')
            image = target/f'probe-{index}'; image.write_bytes(b'\x7fELF synthetic-data-only')
            suites.append({'pkg': f'pkg{index}', 'bench': 'probe', 'source': str(source)})
            rows.append({'reason': 'compiler-artifact', 'package_id': package.as_uri().replace('file:', 'path+file:')+'#0.474.0',
                'manifest_path': str(package/'Cargo.toml'), 'target': {'src_path': str(source),
                'kind': ['bench'], 'crate_types': ['bin'], 'name': 'probe'}, 'fresh': False,
                'features': [], 'profile': {'opt_level': '3', 'debuginfo': 0,
                'debug_assertions': False, 'overflow_checks': False, 'test': False}, 'executable': str(image)})
        rows.append({'reason': 'build-finished', 'success': True})
        self.assertEqual(len(c.validate_artifacts(rows, root, target, suites)), 13)
        mutations = [lambda r: r.pop(), lambda r: r.append(r[-1]),
                     lambda r: r[0].update(fresh=True),
                     lambda r: r[0]['target'].update(kind=['example']),
                     lambda r: r[0]['target'].update(src_path=str(root/'foreign.rs')),
                     lambda r: r[0].update(manifest_path=str(root/'foreign/Cargo.toml')),
                     lambda r: r[0].update(package_id='path+file:///foreign#0.474.0'),
                     lambda r: r[0]['profile'].update(opt_level='0'),
                     lambda r: r[0].update(executable=str(root/'outside-target')),
                     lambda r: r[-1].update(success=False)]
        for change in mutations:
            value = copy.deepcopy(rows); change(value)
            with self.assertRaises((AssertionError, KeyError, ValueError)):
                c.validate_artifacts(value, root, target, suites)
        (target/'probe-0').write_bytes(b'not-ELF')
        with self.assertRaises(AssertionError): c.validate_artifacts(rows, root, target, suites)

    def test_final_custody_runs_on_failure_and_refuses_changed_or_missing_images(self):
        output = OUT/'final-custody'; output.mkdir()
        first, kept = output/'actual.elf', output/'retained.elf'
        first.write_bytes(b'\x7fELF synthetic control'); kept.write_bytes(first.read_bytes())
        images = {'control': {'paths': [first, kept], 'sha256': c.sha(first.read_bytes())}}
        failure = RuntimeError('controlled body/parser/build refusal')
        manifest = {}
        c.finalize([], images, {}, {}, output, manifest, failure)
        self.assertEqual(json.loads((output/'custody-after.json').read_text())['state'], 'partial')
        kept.write_bytes(b'changed')
        with self.assertRaises(AssertionError): c.finalize([], images, {}, {}, output, manifest, failure)
        self.assertEqual(json.loads((output/'custody-after.json').read_text())['state'], 'refused')
        kept.unlink()
        with self.assertRaises(AssertionError): c.finalize([], images, {}, {}, output, manifest, failure)
        with self.assertRaises(AssertionError): c.finalize([], {}, {}, {}, output, manifest, None)

    def test_complete_archives_refuse_missing_out_of_package_embedded_inputs(self):
        root = OUT/'archive-control'; root.mkdir()
        subprocess.run(['git', 'init', '-q', str(root)], check=True)
        c.git(root, 'config', 'user.name', 'Archive control')
        c.git(root, 'config', 'user.email', 'archive@example.invalid')
        (root/'Cargo.toml').write_text('[workspace]\n')
        embedded = root/'examples/component.vue'; embedded.parent.mkdir()
        embedded.write_text('<template>outside Cargo roots</template>\n')
        c.git(root, 'add', '.'); c.git(root, 'commit', '-qm', 'external embedded input control')
        commit = c.git(root, 'rev-parse', 'HEAD').decode().strip()
        before = c.tracked_receipt(root, commit)
        complete = c.git(root, 'archive', '--format=tar.gz', commit, '--', '.')
        self.assertEqual(c.validate_source_archive(complete, before)['trackedBlobs'], 2)
        narrowed = c.git(root, 'archive', '--format=tar.gz', commit, '--', 'Cargo.toml')
        with self.assertRaises(AssertionError): c.validate_source_archive(narrowed, before)

    def test_real_first_long_command_parent_kill_preserves_all_before_proofs(self):
        roots = []
        for role in ['driver', 'base', 'head', 'original', 'current']:
            root = OUT/('kill-source-'+role); root.mkdir()
            subprocess.run(['git', 'init', '-q', str(root)], check=True)
            c.git(root, 'config', 'user.name', 'Custody control')
            c.git(root, 'config', 'user.email', 'custody@example.invalid')
            (root/'Cargo.toml').write_text('[workspace]\nmembers=["crates/vize", "crates/vize_maestro"]\n')
            (root/'Cargo.lock').write_text('version = 4\n')
            for name in ['vize', 'vize_maestro']:
                package = root/'crates'/name; package.mkdir(parents=True)
                (package/'Cargo.toml').write_text('[package]\nname="'+name+'"\nversion="0.0.0"\n')
                (package/'src').mkdir(); (package/'src/lib.rs').write_text('// '+role+' exact bytes\n')
            if role == 'driver':
                for name in ['controller.py', 'custody.py', 'oracle.mjs', 'freeze.json']:
                    (root/name).write_bytes((HERE/name).read_bytes())
            c.git(root, 'add', '.'); c.git(root, 'commit', '-qm', 'source custody control')
            roots.append((role, str(root), c.git(root, 'rev-parse', 'HEAD').decode().strip()))
        output = OUT/'real-kill'; output.mkdir()
        program = f'''
import runpy,os,sys
from pathlib import Path
c=runpy.run_path({str(HERE/'custody.py')!r})
sys.path.insert(0,{str(HERE)!r})
controller=runpy.run_path({str(HERE/'controller.py')!r},run_name="control_import")
output=Path({str(output)!r}); manifest={{"custodyAfter":{{"state":"not-reached"}}}}
for role,root,commit in {roots!r}:
    receipt=c["tracked_receipt"](Path(root),commit)
    c["checkpoint"](output,manifest,role+"Before",receipt)
    paths=["."]
    data=c["recorded"](output/"commands",role+"-archive",["git","archive","--format=tar.gz",commit,"--",*paths],cwd=root)
    controller["validate_source_archive"](data,receipt)
    path=output/(role+"-source.tar.gz")
    with path.open("wb") as stream:stream.write(data);stream.flush();os.fsync(stream.fileno())
    c["checkpoint"](output,manifest,role+"Archive",{{"path":str(path),"sha256":c["sha"](data)}})
for key in ["rustc","cargo","configurationsBefore","lockSha256","targetsBefore"]:
    c["checkpoint"](output,manifest,key,{{"scope":"synthetic control metadata; no build"}})
c["checkpoint"](output,manifest,"activeBuild",{{"role":"base","scope":"controlled first long child"}})
c["recorded"](output/"commands","first-cargo",[{sys.executable!r},"-c","import time; print('first build blocked',flush=True); time.sleep(60)"])
'''
        with (output/'controller.stdout').open('wb') as stdout, (output/'controller.stderr').open('wb') as stderr:
            parent = subprocess.Popen([sys.executable, '-B', '-c', program], stdout=stdout, stderr=stderr)
            child = None
            try:
                deadline = time.monotonic()+10
                while time.monotonic() < deadline:
                    status = output/'commands/first-cargo.status.json'
                    if status.exists():
                        row = json.loads(status.read_text())
                        if row['state'] == 'started' and (output/'commands/first-cargo.stdout').read_bytes() == b'first build blocked\n':
                            child = row['pid']; break
                    if parent.poll() is not None: self.fail((output/'controller.stderr').read_text())
                    time.sleep(.01)
                self.assertIsNotNone(child)
                parent.kill(); parent.wait(timeout=5)
                self.assertEqual(parent.returncode, -signal.SIGKILL)
                manifest = json.loads((output/'manifest.json').read_text())
                self.assertEqual(manifest['custodyAfter'], {'state': 'not-reached'})
                for role, root, commit in roots:
                    self.assertEqual(manifest[role+'Before']['head'], commit)
                    archive = manifest[role+'Archive']
                    self.assertEqual(c.sha(Path(archive['path']).read_bytes()), archive['sha256'])
                for key in ['rustc','cargo','configurationsBefore','lockSha256','targetsBefore','activeBuild']:
                    self.assertIn(key, manifest)
                self.assertEqual(json.loads(status.read_text())['state'], 'started')
                self.assertFalse((output/'comparison.json').exists())
            finally:
                if parent.poll() is None: parent.kill(); parent.wait()
                if child is not None:
                    try: os.killpg(child, signal.SIGKILL)
                    except ProcessLookupError: pass


if __name__ == '__main__':
    result = unittest.main(exit=False)
    (OUT/'result.json').write_text(json.dumps({'tests': result.result.testsRun,
        'failures': len(result.result.failures), 'errors': len(result.result.errors),
        'scope': 'synthetic recipe/custody/real-parent-kill controls only; no compiler or product execution'}, indent=2)+'\n')
    raise SystemExit(not result.result.wasSuccessful())
