import importlib.util
import pathlib
import shlex
import unittest

spec = importlib.util.spec_from_file_location("replay", pathlib.Path(__file__).with_name("autofix-owned-profile-replay.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def fixture(environment=None, arguments=None):
    env = {
        "CARGO_CRATE_NAME": "vize", "CARGO_PKG_NAME": "vize",
        "CARGO_MANIFEST_DIR": "/controlled/source/crates/vize",
        "CARGO_MANIFEST_PATH": "/controlled/source/crates/vize/Cargo.toml",
        "CARGO_PKG_DESCRIPTION": "literal $(do-not-execute) `data` and 'quotes'",
    }
    env.update(environment or {})
    args = arguments or [
        "--crate-name", "vize", "crates/vize/src/lib.rs", "--test",
        "-C", "opt-level=3", "-C", "lto=fat", "-C", "codegen-units=1",
        "-C", "metadata=0123456789abcdef", "-C", "strip=symbols",
        "--out-dir", "/controlled/target/release/out",
    ]
    command = "Running `" + shlex.join([*(name + "=" + value for name, value in env.items()), "rustc", *args]) + "`"
    return command, args


class Replay(unittest.TestCase):
    def plan(self, command, output="/controlled/evidence/symbolized"):
        return module.replay_plan(command, "/controlled/source", output)

    def test_only_strip_and_output_change_with_literal_environment(self):
        command, original = fixture()
        plan = self.plan(command)
        self.assertEqual(plan["originalArguments"], original)
        self.assertEqual(plan["metadata"], "0123456789abcdef")
        self.assertEqual(plan["environment"]["CARGO_PKG_DESCRIPTION"], "literal $(do-not-execute) `data` and 'quotes'")
        self.assertEqual([index for index, pair in enumerate(zip(original, plan["arguments"])) if pair[0] != pair[1]], [13, 15])

    def test_foreign_environment_and_source_refuse(self):
        for env in [{"SECRET_TOKEN": "never accepted"}, {"CARGO_MANIFEST_DIR": "/foreign"}, {"CARGO_CRATE_NAME": "foreign"}, {"CARGO_PKG_NAME": "foreign"}]:
            with self.subTest(environment=list(env)):
                with self.assertRaises(AssertionError): self.plan(fixture(environment=env)[0])

    def test_missing_or_repeated_authority_and_recipe_refuse(self):
        _, original = fixture()
        variants = [
            [arg for arg in original if arg != "--test"],
            ["--crate-name", "vize", *original],
            [*original, "-C", "metadata=1111111111111111"],
            [*original, "--out-dir", "/other"],
            [arg.replace("metadata=0123456789abcdef", "metadata=bad") for arg in original],
            [arg.replace("strip=symbols", "strip=none") for arg in original],
            [arg.replace("crates/vize/src/lib.rs", "crates/foreign/src/lib.rs") for arg in original],
        ]
        for args in variants:
            with self.subTest(args=args):
                with self.assertRaises(AssertionError): self.plan(fixture(arguments=args)[0])

    def test_incomplete_commands_and_source_writes_refuse(self):
        command, _ = fixture()
        for changed in [command[:-1], "other " + command]:
            with self.assertRaises((AssertionError, ValueError)): self.plan(changed)
        for output in ["relative", "/controlled/source/output", "/controlled/target/release/out"]:
            with self.assertRaises(AssertionError): self.plan(command, output)


if __name__ == "__main__":
    unittest.main()
