"""Build the same immutable observer at two frozen sources, then measure once."""

import json
import os
from pathlib import Path
import platform
import shutil
import subprocess

from protocol import BASE, HEAD, OBSERVER, REFERENCE, campaign, now, sha, write

OBSERVER_PATH = "crates/vize_atelier_jsx/tests/child_value_profile.rs"
REFERENCE_PATH = "tests/_fixtures/performance/jsx-mixed-child-values-20261202.raw.json"
FLAGS = {"CARGO_BUILD_JOBS": "2", "CARGO_INCREMENTAL": "0", "CARGO_PROFILE_RELEASE_OPT_LEVEL": "3",
         "CARGO_PROFILE_RELEASE_LTO": "fat", "CARGO_PROFILE_RELEASE_CODEGEN_UNITS": "1",
         "CARGO_PROFILE_RELEASE_DEBUG": "false", "CARGO_PROFILE_RELEASE_DEBUG_ASSERTIONS": "false",
         "CARGO_PROFILE_RELEASE_OVERFLOW_CHECKS": "false", "CARGO_PROFILE_RELEASE_INCREMENTAL": "false",
         "CARGO_PROFILE_RELEASE_PANIC": "unwind"}


def git(path, *args):
    return subprocess.check_output(["git", *args], cwd=path, text=True).strip()


def source(path, expected):
    assert git(path, "rev-parse", "HEAD") == expected, "wrong frozen source commit"
    assert not git(path, "status", "--porcelain"), "measured source is dirty"
    assert sha(path / OBSERVER_PATH) == OBSERVER, "observer bytes changed"
    return {"commit": expected, "tree": git(path, "rev-parse", "HEAD^{tree}"),
            "observerSourceSha256": sha(path / OBSERVER_PATH), "cargoTomlSha256": sha(path / "Cargo.toml"),
            "cargoLockSha256": sha(path / "Cargo.lock")}


def build(side, checkout, target, out, expected):
    assert not target.exists(), "every frozen source needs its own fresh target"
    metadata = {"source": source(checkout, expected), "startUtc": now(),
                "loadBefore": list(os.getloadavg()), "target": str(target), "environmentOverrides": FLAGS}
    command = ["cargo", "+1.100.0", "test", "-p", "vize_atelier_jsx", "--test", "child_value_profile",
               "--release", "--no-run", "--locked", "--jobs", "2", "--target-dir", str(target),
               "--message-format=json-render-diagnostics"]
    metadata["command"] = command
    write(out / (side + "-build.json"), metadata)
    env = os.environ.copy()
    env.update(FLAGS)
    with (out / (side + "-build.stdout.jsonl")).open("x") as stdout, (out / (side + "-build.stderr.log")).open("x") as stderr:
        result = subprocess.run(command, cwd=checkout, env=env, stdout=stdout, stderr=stderr)
    metadata.update({"returnCode": result.returncode, "finishUtc": now(), "loadAfter": list(os.getloadavg())})
    write(out / (side + "-build.json"), metadata)
    result.check_returncode()
    assert source(checkout, expected) == metadata["source"]
    artifacts = []
    for line in (out / (side + "-build.stdout.jsonl")).read_text().splitlines():
        packet = json.loads(line)
        if packet.get("reason") == "compiler-artifact" and packet.get("target", {}).get("name") == "child_value_profile" and packet.get("executable"):
            artifacts.append(packet)
    assert len(artifacts) == 1
    artifact = artifacts[0]
    assert artifact["target"]["kind"] == ["test"] and artifact["profile"]["opt_level"] == "3"
    assert not artifact["profile"]["debug_assertions"] and not artifact["profile"]["overflow_checks"]
    binary = out / "binaries" / side
    shutil.copy2(artifact["executable"], binary)
    metadata.update({"artifact": artifact, "binarySha256": sha(binary), "binaryBytes": binary.stat().st_size})
    write(out / (side + "-build.json"), metadata)
    return binary, metadata


def main():
    out = Path(os.environ["RUNNER_TEMP"]) / "jsx-render-expression-profile"
    out.mkdir(exist_ok=False)
    (out / "binaries").mkdir()
    provenance = {"schema": "vize.jsx-render-expression-profile.provenance.v1", "startUtc": now(),
                  "control": {key: os.environ.get(key) for key in ["GITHUB_SHA", "GITHUB_WORKFLOW_SHA", "GITHUB_WORKFLOW_REF",
                              "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "GITHUB_REPOSITORY", "GITHUB_EVENT_NAME", "GITHUB_REF"]},
                  "host": {"platform": platform.platform(), "uname": subprocess.check_output(["uname", "-a"], text=True),
                           "cpu": subprocess.check_output(["lscpu"], text=True), "cpuCount": os.cpu_count()},
                  "rustc": subprocess.check_output(["rustc", "+1.100.0", "-Vv"], text=True),
                  "cargo": subprocess.check_output(["cargo", "+1.100.0", "-V"], text=True),
                  "buildFlags": FLAGS, "driverSha256": sha(Path(__file__)),
                  "protocolSha256": sha(Path(__file__).with_name("protocol.py")), "builds": {}}
    write(out / "provenance.json", provenance)
    try:
        assert os.environ["GITHUB_EVENT_NAME"] == "push"
        assert os.environ["GITHUB_REF"] == "refs/heads/ci/render-expression-profile-observer"
        assert (os.environ["PROFILE_BASE_SHA"], os.environ["PROFILE_HEAD_SHA"], os.environ["PROFILE_OBSERVER_SHA256"]) == (BASE, HEAD, OBSERVER)
        assert provenance["rustc"].startswith("rustc 1.100.0 ")
        for flag in ["RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER"]:
            assert not os.environ.get(flag), "unexpected compiler override: " + flag
        checkouts = {"base": Path(os.environ["PROFILE_BASE_CHECKOUT"]), "head": Path(os.environ["PROFILE_HEAD_CHECKOUT"])}
        reference_file = checkouts["head"] / REFERENCE_PATH
        assert sha(reference_file) == REFERENCE
        reference = json.loads(reference_file.read_text())
        shutil.copy2(reference_file, out / "accepted-baseline-reference.json")
        provenance["acceptedBaselineReferenceSha256"] = REFERENCE
        binaries = {}
        for side, expected in [("base", BASE), ("head", HEAD)]:
            target = Path(os.environ["RUNNER_TEMP"]) / ("jsx-render-expression-target-" + side)
            binaries[side], provenance["builds"][side] = build(side, checkouts[side], target, out, expected)
            write(out / "provenance.json", provenance)
        campaign(out, binaries, reference, provenance)
        provenance["status"] = "complete"
    except BaseException as error:
        provenance.update({"status": "failed", "failure": repr(error)})
        raise
    finally:
        provenance["finishUtc"] = now()
        write(out / "provenance.json", provenance)
        (out / "SHA256SUMS").write_text("".join(
            f"{sha(path)}  {path.relative_to(out)}\n" for path in sorted(out.rglob("*")) if path.is_file()))


if __name__ == "__main__":
    main()
