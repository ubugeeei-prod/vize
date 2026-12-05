"""Tiny owned Git/filesystem controls. No Cargo, native product or dependency install."""
import os, subprocess, tempfile, unittest
from pathlib import Path
from source_custody import source_receipt
import observe

class SourceControls(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name).resolve()
        (self.root/"src").mkdir()
        (self.root/"src/input.txt").write_text("source\n")
        (self.root/".gitignore").write_text("node_modules/\ntarget/\nprivate/\n")
        def git(*args):
            return subprocess.check_output(["git","-C",str(self.root),*args],stderr=subprocess.PIPE)
        self.git = git
        git("init","-q")
        git("add",".")
        git("-c","user.name=Owned control","-c","user.email=control@example.invalid","commit","-qm","fixture")
        self.head = git("rev-parse","HEAD").decode().strip()

    def test_original_bytes_and_owned_overlay(self):
        before = source_receipt(self.root,self.head)
        self.assertGreater(before["trackedFilesRead"],0)
        (self.root/"src/input.txt").write_text("observer\n")
        after = source_receipt(self.root,self.head,{"src/input.txt":b"observer\n"})
        self.assertEqual(before["canonicalSha256"],after["canonicalSha256"])
        self.assertNotEqual(before["observedSha256"],after["observedSha256"])

    def test_same_size_mtime_tamper_is_refused(self):
        target = self.root/"src/input.txt"
        old = target.stat()
        target.write_text("SOURCE\n")
        os.utime(target,ns=(old.st_atime_ns,old.st_mtime_ns))
        with self.assertRaisesRegex(AssertionError,"changed tracked bytes"):
            source_receipt(self.root,self.head)

    def test_physical_parent_symlink_is_refused(self):
        target = self.root/"src"
        target.rename(self.root/"other")
        target.symlink_to(self.root/"other",target_is_directory=True)
        with self.assertRaisesRegex(AssertionError,"physical parent"):
            source_receipt(self.root,self.head)

    def test_executable_mode_change_is_refused(self):
        (self.root/"src/input.txt").chmod(0o755)
        with self.assertRaisesRegex(AssertionError,"executable mode"):
            source_receipt(self.root,self.head)

    def test_unknown_ignored_input_is_refused(self):
        (self.root/"private").mkdir()
        (self.root/"private/secret.txt").write_text("unreviewed\n")
        with self.assertRaisesRegex(AssertionError,"unexpected ignored"):
            source_receipt(self.root,self.head)

    def test_owned_node_modules_inventory_detects_changed_provider(self):
        node = self.root/"node_modules/fixture/node/bin/node"
        corsa = self.root/"node_modules/fixture/lib/tsc"
        for file in [node,corsa]:
            file.parent.mkdir(parents=True,exist_ok=True)
            file.write_text("not executable; owned control only\n")
        source_receipt(self.root,self.head)
        before = observe.installed_inputs(self.root)
        corsa.write_text("different owned control\n")
        self.assertNotEqual(before,observe.installed_inputs(self.root))

    def test_external_installed_link_is_refused(self):
        (self.root/"node_modules").mkdir()
        (self.root/"node_modules/escape").symlink_to(self.root.parent)
        with self.assertRaisesRegex(AssertionError,"external installed"):
            observe.installed_inputs(self.root)

    def archive(self):
        out = self.root/"capture"
        out.mkdir()
        def command(label,argv,cwd=None,env=None,timeout=None):
            return subprocess.check_output(argv,cwd=cwd,stderr=subprocess.PIPE,timeout=timeout)
        return observe.archive(command,"owned-source",self.root,self.head,["."],out/"source.tar.gz")

    def test_full_archive_covers_nonrust_embedded_schema(self):
        schema = self.root/"npm/cli/schemas/vize.config.schema.json"
        schema.parent.mkdir(parents=True)
        schema.write_text('{"whole":"embedded input"}\n')
        self.git("add","."); self.git("-c","user.name=Owned control","-c","user.email=control@example.invalid","commit","-qm","embedded input")
        self.head = self.git("rev-parse","HEAD").decode().strip()
        receipt = self.archive()
        self.assertTrue(receipt["allSelectedTrackedBlobsVerified"])
        self.assertGreaterEqual(receipt["trackedBlobCount"],3)

    def test_full_archive_refuses_export_ignored_schema(self):
        schema = self.root/"npm/cli/schemas/vize.config.schema.json"
        schema.parent.mkdir(parents=True); schema.write_text("{}\n")
        (self.root/".gitattributes").write_text("npm/cli/schemas/vize.config.schema.json export-ignore\n")
        self.git("add","."); self.git("-c","user.name=Owned control","-c","user.email=control@example.invalid","commit","-qm","export refusal")
        self.head = self.git("rev-parse","HEAD").decode().strip()
        with self.assertRaisesRegex(AssertionError,"archive lost tracked bytes"):
            self.archive()

    def test_full_archive_covers_tracked_symlink(self):
        (self.root/"src/link").symlink_to("input.txt")
        self.git("add","."); self.git("-c","user.name=Owned control","-c","user.email=control@example.invalid","commit","-qm","link fixture")
        self.head = self.git("rev-parse","HEAD").decode().strip()
        self.assertTrue(self.archive()["allSelectedTrackedBlobsVerified"])

    def test_native_produced_image_survives_wrong_feature_refusal(self):
        output = self.root/"capture"; output.mkdir()
        executable = output/"target/ci/examples/lint_history_observer"
        executable.parent.mkdir(parents=True); image=b"inert native image; never executes\n"
        executable.write_bytes(image); executable.chmod(0o755)
        artifact={"reason":"compiler-artifact","executable":str(executable),"manifest_path":str(self.root/"crates/vize_patina/Cargo.toml"),
                  "target":{"name":"lint_history_observer","kind":["example"],"src_path":str(self.root/"crates/vize_patina/examples/lint_history_observer/main.rs")},
                  "features":["wrong"],"fresh":False}
        manifest={}
        with self.assertRaises(AssertionError):
            observe.capture_prebuild([artifact,{"reason":"build-finished","success":True}],self.root,output,manifest)
        self.assertEqual((output/"binaries/prebuilt-observer").read_bytes(),image)
        self.assertEqual(manifest["prebuildArtifact"],artifact)
        self.assertNotIn("prebuiltAdmitted",manifest)

if __name__ == "__main__":
    unittest.main()
