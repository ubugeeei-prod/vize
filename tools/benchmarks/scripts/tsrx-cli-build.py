"""Unmerged qualification driver: fresh normal CLI builds, no observer injection."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess

root = Path.cwd()
profile = os.environ["BENCH_PROFILE"]
assert profile in ("release", "ci-opt")
out = root / "tsrx-cli-evidence"
out.mkdir()


def run(args, cwd=root):
    return subprocess.run(args, cwd=cwd, check=True, text=True, capture_output=True).stdout.strip()


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def write(name, value):
    (out / name).write_text(json.dumps(value, indent=2) + "\n")


version = json.loads((root / "base/package.json").read_text())["version"]
receipts = {}
for side in ("base", "head"):
    source = root / side
    expected = os.environ[side.upper() + "_SHA"]
    assert run(["git", "rev-parse", "HEAD"], source) == expected
    assert not run(["git", "status", "--porcelain", "--untracked-files=no"], source)
    target = Path(os.environ["RUNNER_TEMP"]) / f"tsrx-cli-{os.environ['GITHUB_RUN_ID']}-{profile}-{side}"
    assert not target.exists(), "fresh independent target required"
    args = ["cargo"]
    if profile == "release":
        args += ["zigbuild", "--locked", "--release", "-p", "vize", "--target", "x86_64-unknown-linux-gnu.2.17"]
    else:
        args += ["build", "--locked", "--profile", "ci-opt", "-p", "vize",
                 "--config", 'profile.ci-opt.inherits="release"',
                 "--config", 'profile.ci-opt.lto="thin"',
                 "--config", "profile.ci-opt.codegen-units=16",
                 "--config", 'profile.ci-opt.package.vize.strip="symbols"']
    args += ["--message-format=json-render-diagnostics"]
    env = {**os.environ, "CARGO_TARGET_DIR": str(target), "VIZE_RELEASE_VERSION": version}
    stdout_path = out / f"build-{side}.jsonl"
    stderr_path = out / f"build-{side}.stderr"
    with stdout_path.open("w") as stdout, stderr_path.open("w") as stderr:
        subprocess.run(args, cwd=source, env=env, stdout=stdout, stderr=stderr, check=True)
    records = [json.loads(line) for line in stdout_path.read_text().splitlines()]
    artifacts = [row for row in records if row.get("reason") == "compiler-artifact"
                 and row["target"]["name"] == "vize" and "bin" in row["target"]["kind"]]
    assert len(artifacts) == 1
    artifact = artifacts[0]
    assert artifact["fresh"] is False
    assert "profiling" not in artifact["features"]
    assert set(artifact["features"]) == {"default", "glyph", "maestro"}, artifact["features"]
    assert artifact["profile"]["debug_assertions"] is False
    assert artifact["profile"]["test"] is False
    executable = Path(artifact["executable"])
    relative_binary = Path("x86_64-unknown-linux-gnu/release/vize" if profile == "release" else "ci-opt/vize")
    assert executable == target / relative_binary
    glibc = None
    if profile == "release":
        glibc = run(["node", "tools/ci/commands/github/verify-glibc-symbols.ts", str(executable)], source)
    binary = out / f"{side}-vize"
    shutil.copy2(executable, binary)
    assert run(["git", "rev-parse", "HEAD"], source) == expected
    assert not run(["git", "status", "--porcelain", "--untracked-files=no"], source)
    cargo_config = Path.home() / ".cargo/config.toml"
    receipts[side] = {
        "sourceSha": expected, "treeSha": run(["git", "rev-parse", "HEAD^{tree}"], source),
        "sourceRoot": str(source), "targetDir": str(target), "targetStartedEmpty": True,
        "binary": str(binary), "binarySha256": digest(binary), "binaryBytes": binary.stat().st_size,
        "defaultAllocator": "normal CLI mimalloc::MiMalloc; no profiling feature or observer injection",
        "profile": profile, "releaseVersion": version, "command": args, "cargoArtifact": artifact,
        "rustc": run(["rustc", "-Vv"]), "cargo": run(["cargo", "--version"]),
        "zig": run(["zig", "version"]) if profile == "release" else None,
        "cargoZigbuild": run(["cargo", "zigbuild", "--version"]) if profile == "release" else None,
        "glibcVerification": glibc,
        "manifests": {name: digest(source / name) if (source / name).exists() else None
                      for name in ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", ".cargo/config"]},
        "manifestText": (source / "Cargo.toml").read_text(),
        "userCargoConfigSha256": digest(cargo_config) if cargo_config.exists() else None,
        "compilerEnvironment": {key: env.get(key) for key in [
            "RUSTC", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "RUSTFLAGS", "RUSTUP_TOOLCHAIN",
            "CARGO_ENCODED_RUSTFLAGS", "CARGO_TARGET_DIR", "CARGO_BUILD_TARGET", "CARGO_BUILD_JOBS",
            "CARGO_INCREMENTAL", "CARGO_PROFILE_RELEASE_LTO", "CARGO_PROFILE_RELEASE_CODEGEN_UNITS",
            "CARGO_PROFILE_RELEASE_STRIP", "CARGO_PROFILE_CI_OPT_LTO", "CARGO_PROFILE_CI_OPT_CODEGEN_UNITS",
            "VIZE_RELEASE_VERSION"]},
        "sourceMainSha256": digest(source / "crates/vize/src/main.rs"),
    }
    write(f"build-{side}.json", receipts[side])
os.sync()
write("builds.json", {"driverSha": os.environ["DRIVER_SHA"], "profile": profile,
                       "buildDriverSha256": digest(Path(__file__)), "roles": receipts})
