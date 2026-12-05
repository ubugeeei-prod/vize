"""Mock selection callbacks and inert tiny executable files only. Never invoke tools."""
import json, os, tempfile, unittest
from pathlib import Path
import compiler_executables as E

class CompilerExecutableControls(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name).resolve();self.out=self.root/"evidence";self.out.mkdir()
        self.bin=self.root/"shim";self.bin.mkdir();self.tools=self.root/"toolchain";self.tools.mkdir()
        self.other=self.root/"other";self.other.mkdir();self.manifest={};self.calls=[]
        for name in E.NAMES:
            file=self.bin/name;file.write_bytes(b"inert rustup shim\n");file.chmod(0o755)
        for directory in (self.tools,self.other):
            for name in ("rustc","cargo"):
                file=directory/name;file.write_bytes(("inert "+directory.name+" "+name+"\n").encode());file.chmod(0o755)
        self.selected={(name,pin):self.tools/name for name in ("rustc","cargo") for pin in (False,True)}
    def lookup(self,name):return str(self.bin/name)
    def command(self,label,argv,cwd=None,timeout=None):
        self.assertEqual(cwd,self.root);self.assertEqual(timeout,30)
        self.assertEqual(argv[:2],[str(self.bin/"rustup"),"which"])
        pin=len(argv)==5
        self.assertEqual(argv[2:-1],["--toolchain","1.100.0"] if pin else [])
        self.calls.append((label,argv));return (str(self.selected[(argv[-1],pin)])+"\n").encode()
    def before(self):return E.before(self.root,self.out,self.manifest,self.command,self.lookup)
    def after(self):return E.after(self.root,self.out,self.manifest,self.command,self.lookup)
    def test_unchanged_shims_selected_images_and_repeat_finally(self):
        row=self.before();self.assertEqual(row["state"],"admitted");self.assertEqual(len(self.calls),4)
        self.assertEqual(len(list((self.out/"compiler-executables").iterdir())),3)
        self.assertEqual(self.after()["state"],"verified");self.assertEqual(self.after()["state"],"verified")
        self.assertTrue((self.out/"compiler-executables-after-1.json").exists());self.assertTrue((self.out/"compiler-executables-after-2.json").exists())
        for value in row["routes"].values():self.assertEqual(Path(value["retained"]["path"]).read_bytes(),b"inert rustup shim\n")
    def test_default_selection_mismatch_refuses_after_retaining_both(self):
        self.selected[("cargo",False)]=self.other/"cargo"
        with self.assertRaisesRegex(AssertionError,"source-selected toolchain differs"):self.before()
        rows=self.manifest["compilerExecutableBefore"]["selections"]
        self.assertEqual(len(rows),4)
        self.assertNotEqual(rows["cargo:source-cwd"]["image"]["sha256"],rows["cargo:explicit-1.100.0"]["image"]["sha256"])
        self.assertTrue(all(Path(row["retained"]["path"]).exists() for row in rows.values()))
    def test_wrong_path_cargo_refuses_after_retaining(self):
        (self.bin/"cargo").write_bytes(b"different inert cargo shim\n")
        with self.assertRaisesRegex(AssertionError,"PATH executable does not route"):self.before()
        self.assertEqual(len(self.manifest["compilerExecutableBefore"]["routes"]),3)
    def test_changed_selected_bytes_same_mtime_refuses_and_retains_changed(self):
        self.before();path=self.tools/"rustc";old=path.stat();data=path.read_bytes();path.write_bytes(data.upper());os.utime(path,ns=(old.st_atime_ns,old.st_mtime_ns))
        with self.assertRaisesRegex(AssertionError,"finally custody refused"):self.after()
        self.assertEqual(len(list((self.out/"compiler-executables").iterdir())),4)
        self.assertEqual(json.loads((self.out/"compiler-executables-after-1.json").read_text())["state"],"refused")
    def test_changed_path_symlink_route_refuses(self):
        route=self.bin/"cargo";route.unlink();route.symlink_to("rustup");self.before()
        route.unlink();route.symlink_to("rustc")
        with self.assertRaisesRegex(AssertionError,"finally custody refused"):self.after()
    def test_parent_symlink_edges_are_retained_and_checked(self):
        actual=self.bin;alias=self.root/"shim-alias";alias.symlink_to(actual,target_is_directory=True)
        self.lookup=lambda name:str(alias/name)
        self.command=lambda label,argv,cwd=None,timeout=None:(str(self.tools/argv[-1])+"\n").encode()
        row=self.before();self.assertEqual(row["routes"]["cargo"]["symlinks"][0]["path"],str(alias))
        self.assertEqual(self.after()["state"],"verified")
    def test_changed_selected_mode_refuses(self):
        self.before();(self.tools/"cargo").chmod(0o700)
        with self.assertRaisesRegex(AssertionError,"finally custody refused"):self.after()
    def test_partial_selection_failure_is_durable_and_refused(self):
        original=self.command
        def fails(label,argv,cwd=None,timeout=None):
            if argv[-1]=="rustc" and len(argv)==3:raise RuntimeError("mock selection failed")
            return original(label,argv,cwd,timeout)
        self.command=fails
        with self.assertRaisesRegex(AssertionError,"discovery refused"):self.before()
        partial=json.loads((self.out/"manifest.json").read_text())["compilerExecutableBefore"]
        self.assertEqual(partial["state"],"captured");self.assertEqual(len(partial["routes"]),3);self.assertEqual(len(partial["selections"]),3)
        with self.assertRaisesRegex(AssertionError,"finally custody refused"):self.after()
    def test_retained_image_tamper_refuses(self):
        row=self.before();Path(row["selections"]["cargo:source-cwd"]["retained"]["path"]).write_bytes(b"tamper\n")
        with self.assertRaisesRegex(AssertionError,"finally custody refused"):self.after()
    def test_relative_selected_path_refuses_after_route_images_retained(self):
        self.command=lambda *args,**kwargs:b"relative/toolchain/rustc\n"
        with self.assertRaisesRegex(AssertionError,"discovery refused"):self.before()
        self.assertEqual(len(self.manifest["compilerExecutableBefore"]["routes"]),3)
    def test_changed_selected_route_with_same_bytes_refuses(self):
        self.before()
        for name in ("rustc","cargo"):
            (self.other/name).write_bytes((self.tools/name).read_bytes())
            for pin in (False,True):self.selected[(name,pin)]=self.other/name
        with self.assertRaisesRegex(AssertionError,"finally custody refused"):self.after()
    def test_selected_direct_executable_route_is_supported(self):
        original=self.lookup
        self.lookup=lambda name:str(self.tools/name) if name!="rustup" else original(name)
        self.assertEqual(self.before()["state"],"admitted");self.assertEqual(self.after()["state"],"verified")

if __name__ == "__main__":unittest.main()
