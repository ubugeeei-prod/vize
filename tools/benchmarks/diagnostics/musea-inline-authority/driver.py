#!/usr/bin/env python3
"""Frozen Musea authority proof, authenticated report reuse; no speed claim."""
import difflib
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import sys
import tomllib
import zipfile

HERE = Path(__file__).resolve().parent
WORKSPACE = Path(os.environ.get("GITHUB_WORKSPACE", Path.cwd())).resolve()
RESULTS = WORKSPACE / "results"
PIN = json.loads((HERE / "final-source-pin.json").read_text())
PROTECTED = json.loads((HERE / "protected-source-pins.json").read_text())
SEVEN = json.loads((HERE / "seven-input-pins.json").read_text())
ART_IDS = ("musea_parse_art_define_art", "musea_parse_art_legacy_attrs", "musea_parse_art_inline")
ALL_IDS = tuple(x["id"] for x in SEVEN) + ART_IDS
EXAMPLE = "crates/vize_musea/examples/musea_authority_observer.rs"
QUALIFIED = "5b9e2ecf17fcc6697e99ee75897e2404a9870fbd"
PRIOR_RUN = 47500157741
PRIOR_JOB = 145612140410
PRIOR_ARTIFACT = 15924378804
PRIOR_DRIVER = "4ed299db8df4d613e1bc3a91c1e2f6d2152feaad"
PRIOR_ZIP_SHA = "e623146959edcf5badd3391fc5489fea8d66507c30d23b7f5f97f15155f17f8b"
AUTHORITY_SHA = "c9644c01be5e2425d2d1cef53caaa5531f303ff00451c6539676f6b3cf82af1d"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n")


def git(role, *args):
    return subprocess.check_output(["git", "-C", str(WORKSPACE / role), *args])


def target(role):
    return Path(os.environ["RUNNER_TEMP"]) / (
        f'musea-authority-{os.environ["GITHUB_RUN_ID"]}-'
        f'{os.environ["GITHUB_RUN_ATTEMPT"]}-{role}')


def owned_executable(role, value):
    path = Path(value)
    if not path.is_absolute():
        path = WORKSPACE / role / path
    path = path.resolve(strict=True)
    assert path.is_relative_to(target(role).resolve(strict=True)), (role, "foreign executable", str(path))
    assert path.is_file() and os.access(path, os.X_OK)
    return path


def raw_input(role, pin):
    data = (WORKSPACE / role / pin["source"]).read_bytes()
    if "constant" in pin:
        expression = rb"const\s+" + pin["constant"].encode() + rb':\s*&str\s*=\s*r(#+)"(.*?)"\1\s*;'
        matches = re.findall(expression, data, re.S)
        assert len(matches) == 1, pin["id"]
        data = matches[0][1]
    assert len(data) == pin["rawBytes"] and sha(data) == pin["sha256"], pin["id"]
    return data


def prepare():
    assert re.fullmatch(r"[0-9a-f]{40}", PIN["head"]), "final reviewed source pin required"
    assert PIN["head"] == os.environ["HEAD_SHA"] and QUALIFIED == os.environ["BASE_SHA"]
    assert git("driver", "rev-parse", "HEAD").decode().strip() == os.environ["DRIVER_SHA"]
    for key in ("RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "CARGO_BUILD_TARGET"):
        assert not os.environ.get(key), key
    authority = (HERE / "authority.vue").read_bytes()
    assert len(authority) == 1943 and sha(authority) == AUTHORITY_SHA
    records = {}
    for role in ("base", "head", "candidate"):
        source = WORKSPACE / role
        expected = QUALIFIED if role == "base" else PIN["head"]
        assert git(role, "rev-parse", "HEAD").decode().strip() == expected
        assert not git(role, "status", "--porcelain", "--untracked-files=all")
        if role != "base":
            assert git(role, "rev-parse", "HEAD^{tree}").decode().strip() == PIN["tree"]
            assert (source / PIN["fixture"]).read_bytes() == authority
            companion = (source / PIN["companion"]).read_bytes()
            assert len(companion) == PIN["companion_bytes"] and sha(companion) == PIN["companion_sha256"]
            expected_path = RESULTS / "inputs/proposed-companion-owned.json"
            expected_path.parent.mkdir(parents=True, exist_ok=True)
            if expected_path.exists():
                assert expected_path.read_bytes() == companion
            expected_path.write_bytes(companion)
            for changed in PIN["allowed_changes_from_be"]:
                assert git(role, "ls-tree", "HEAD", "--", changed["path"]).decode().strip() == changed["after_entry"]
            for path, pin in PROTECTED["files"].items():
                data = (source / path).read_bytes()
                assert len(data) == pin["bytes"] and sha(data) == pin["sha256"], path
                assert git(role, "rev-parse", "HEAD:" + path).decode().strip() == pin["git_blob_oid"]
            for pin in SEVEN:
                raw_input(role, pin)
        else:
            assert (source / "examples/vite-musea/src/components/MuseaBadge.vue").read_bytes() == authority
        paths = ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml", ".cargo/config.toml",
            "crates/vize_musea/Cargo.toml", "crates/vize_musea/src/parse.rs", "crates/vize_musea/src/types.rs",
            "crates/vize_musea/benches/davinci_art.rs", "docs/davinci/plan/budgets.toml",
            "tools/benchmarks/crates/davinci_harness/Cargo.toml", "tools/commands/davinci/bench-compare.rs"]
        if role != "base":
            paths += [item["path"] for item in PIN["allowed_changes_from_be"] if item["path"] not in paths]
        record = {"head": expected, "target": str(target(role)), "files": {}}
        for path in paths:
            data = (source / path).read_bytes()
            record["files"][path] = {"bytes": len(data), "sha256": sha(data),
                "git_blob_oid": git(role, "rev-parse", "HEAD:" + path).decode().strip()}
            dest = RESULTS / "custody" / role / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
        record["declared_profiles"] = tomllib.loads((source / "Cargo.toml").read_text()).get("profile", {})
        record["declared_features"] = tomllib.loads((source / "crates/vize_musea/Cargo.toml").read_text()).get("features", {})
        record["input"] = {"bytes": len(authority), "sha256": sha(authority)}
        assert not target(role).exists(), (role, "fresh independent target required")
        target(role).mkdir()
        (target(role) / ".musea-proof-owned").write_text(expected + "\n")
        records[role] = record
    assert git("head", "rev-parse", "HEAD^{tree}") == git("candidate", "rev-parse", "HEAD^{tree}")
    for role in ("base", "head"):
        dest = WORKSPACE / role / EXAMPLE
        assert not dest.exists()
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes((HERE / "observer.rs").read_bytes())
        assert git(role, "status", "--porcelain", "--untracked-files=all").decode().strip() == "?? " + EXAMPLE
    assert not list((WORKSPACE / "candidate/tools/benchmarks/results/davinci").glob("*.json"))
    write_json(RESULTS / "custody/sources.json", records)
    commands = {"rustc": ["rustc", "-Vv"], "cargo": ["cargo", "-Vv"],
        "rust_script": ["rust-script", "--version"], "kernel": ["uname", "-a"], "cpu": ["lscpu"],
        "linker": [str(Path(os.environ["RUNNER_TEMP"]) / "wild-install/wild"), "--version"]}
    versions = {key: subprocess.check_output(command, text=True) for key, command in commands.items()}
    assert "rustc 1.100.0 " in versions["rustc"] and "host: x86_64-unknown-linux-gnu" in versions["rustc"]
    assert "0.9.0" in versions["linker"]
    host_config = Path.home() / ".cargo/config.toml"
    if host_config.exists():
        (RESULTS / "custody/host-cargo-config.toml").write_bytes(host_config.read_bytes())
    keys = ["BASE_SHA", "HEAD_SHA", "DRIVER_SHA", "RUSTUP_TOOLCHAIN", "RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS",
        "CARGO_BUILD_JOBS", "CARGO_INCREMENTAL", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER"]
    write_json(RESULTS / "custody/environment.json", {"versions": versions,
        "env": {key: os.environ.get(key) for key in keys},
        "observer_sha256": sha((HERE / "observer.rs").read_bytes()),
        "driver_files": {str(path.relative_to(HERE)): sha(path.read_bytes())
            for path in HERE.rglob("*") if path.is_file()},
        "workflow_sha256": sha((WORKSPACE / "driver/.github/workflows/03-criterion.yml").read_bytes())})


def api(relative):
    return json.loads(subprocess.check_output(["gh", "api", f"repos/{os.environ['GITHUB_REPOSITORY']}/{relative}"]))


def reuse():
    directory = RESULTS / "reused"
    directory.mkdir(parents=True, exist_ok=True)
    run = api(f"actions/runs/{PRIOR_RUN}")
    job = api(f"actions/jobs/{PRIOR_JOB}")
    artifact = api(f"actions/artifacts/{PRIOR_ARTIFACT}")
    for name, value in (("run", run), ("job", job), ("artifact", artifact)):
        write_json(directory / (name + ".json"), value)
    assert run["id"] == PRIOR_RUN and run["run_attempt"] == 1 and run["head_sha"] == PRIOR_DRIVER
    assert run["status"] == "completed" and run["conclusion"] == "failure"
    assert job["id"] == PRIOR_JOB and job["run_id"] == PRIOR_RUN and job["conclusion"] == "failure"
    assert job["head_sha"] == PRIOR_DRIVER and job["labels"] == ["ubuntu-latest"]
    steps = {step["name"]: step["conclusion"] for step in job["steps"]}
    for name in ("Verify source guards, original pins and exact existing controls",
            "Compare complete output, source links, maps and capacity controls",
            "Run and require the new exact unit regression", "Finalize custody without changing prior outcomes",
            "Upload raw receipts, complete outputs, maps and canonical reports"):
        assert steps[name] == "success", name
    assert steps["Run the unchanged canonical allocation gate"] == "failure"
    assert all(value == ("failure" if name == "Run the unchanged canonical allocation gate" else "success")
        for name, value in steps.items()), "prior red must be solely the canonical step"
    assert artifact["id"] == PRIOR_ARTIFACT and not artifact["expired"]
    assert artifact["workflow_run"]["id"] == PRIOR_RUN and artifact["workflow_run"]["head_sha"] == PRIOR_DRIVER
    assert artifact["digest"] == "sha256:" + PRIOR_ZIP_SHA
    archive = directory / "authenticated-original.zip"
    with archive.open("wb") as output:
        subprocess.run(["gh", "api", f"repos/{os.environ['GITHUB_REPOSITORY']}/actions/artifacts/{PRIOR_ARTIFACT}/zip"],
            stdout=output, check=True)
    assert sha(archive.read_bytes()) == PRIOR_ZIP_SHA and archive.stat().st_size == artifact["size_in_bytes"]
    extracted = Path(os.environ["RUNNER_TEMP"]) / f'musea-prior-artifact-{os.environ["GITHUB_RUN_ID"]}'
    assert not extracted.exists()
    extracted.mkdir()
    with zipfile.ZipFile(archive) as zipped:
        files = [item for item in zipped.infolist() if not item.is_dir()]
        assert len(files) == 220 and sum(item.file_size for item in files) < 30_000_000
        assert len({item.filename for item in files}) == len(files)
        for item in files:
            path = Path(item.filename)
            assert not path.is_absolute() and ".." not in path.parts
            assert not stat.S_ISLNK(item.external_attr >> 16)
            data = zipped.read(item)
            assert not data.startswith(b"\x7fELF"), "no binary payload permitted"
            dest = extracted / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(data)
    manifest = json.loads((extracted / "receipt-sha256.json").read_text())
    assert len(manifest) == 219
    present = {str(path.relative_to(extracted)) for path in extracted.rglob("*") if path.is_file()}
    assert present == set(manifest) | {"receipt-sha256.json"}
    for path, expected in manifest.items():
        assert sha((extracted / path).read_bytes()) == expected, path
    old_custody = json.loads((extracted / "custody/candidate-source.json").read_text())
    assert old_custody["head"] == PROTECTED["source"]
    for path, old in old_custody["files"].items():
        assert PROTECTED["files"][path] == old, path
    for pin in SEVEN:
        assert old_custody["inputs"][pin["id"]] == {"bytes": pin["rawBytes"], "sha256": pin["sha256"]}
    old_status = json.loads((extracted / "canonical/status.json").read_text())
    assert old_status["actual_exit_status"] == 1 and old_status["complete_seven_reports"]
    assert old_status["fail_lines"] == ["FAIL musea_parse_art_inline allocs 10 -> 9 (exact gate against budgets.toml: allocs are deterministic and machine-independent)"]
    assert set(old_status["executables"]) == {"davinci_storage", "davinci_markup", "davinci_art"}
    old_environment = json.loads((extracted / "custody/environment.json").read_text())
    assert "rustc 1.100.0 " in old_environment["versions"]["rustc"] and "0.9.0" in old_environment["versions"]["linker"]
    current_environment = json.loads((RESULTS / "custody/environment.json").read_text())
    assert old_environment["versions"]["rustc"] == current_environment["versions"]["rustc"]
    for key in ("RUSTUP_TOOLCHAIN", "RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_BUILD_JOBS",
            "CARGO_INCREMENTAL", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER"):
        assert old_environment["env"].get(key) == current_environment["env"].get(key), key
    assert (extracted / "custody/host-cargo-config.toml").read_bytes() == (
        RESULTS / "custody/host-cargo-config.toml").read_bytes(), "host Cargo/linker flags must match"
    report_dir = WORKSPACE / "candidate/tools/benchmarks/results/davinci"
    report_dir.mkdir(parents=True, exist_ok=True)
    reports = {}
    for pin in SEVEN:
        path = extracted / "canonical/reports" / (pin["id"] + ".json")
        raw = path.read_bytes()
        row = json.loads(raw)
        assert row["bench_id"] == pin["id"] and row["platform"] == "linux"
        assert row["harness_version"] == "0.474.0"
        for destination in (report_dir / path.name, directory / "reports" / path.name):
            destination.parent.mkdir(parents=True, exist_ok=True)
            destination.write_bytes(raw)
        reports[pin["id"]] = {"bytes": len(raw), "sha256": sha(raw), "report": row}
    selected = ["receipt-sha256.json", "canonical/status.json", "canonical/gate.log",
        "custody/candidate-source.json", "custody/environment.json", "custody/final-states.json",
        "comparison/complete-comparison.json"]
    for relative in selected:
        dest = directory / "original" / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(extracted / relative, dest)
    write_json(directory / "verification.json", {"run": PRIOR_RUN, "job": PRIOR_JOB,
        "artifact": PRIOR_ARTIFACT, "zip_sha256": PRIOR_ZIP_SHA, "verified_files": len(manifest),
        "missing": [], "mismatched": [], "reports": reports, "source": PROTECTED["source"],
        "scope": "Only seven actual prior reports reused, with explicit original source/provider/binary/profile custody. No timing comparison."})


def executable(role):
    candidates = []
    artifacts = []
    for line in (RESULTS / f"build/{role}.jsonl").read_text().splitlines():
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            continue
        if message.get("reason") != "compiler-artifact":
            continue
        artifacts.append(message)
        if message["target"]["name"] == "musea_authority_observer" and message.get("executable"):
            assert Path(message["target"]["src_path"]).resolve() == (WORKSPACE / role / EXAMPLE).resolve()
            candidates.append(message)
    assert len(candidates) == 1
    matched = candidates[0]
    assert not matched["fresh"], "observer must compile in its independent fresh target"
    binary = owned_executable(role, matched["executable"])
    data = binary.read_bytes()
    assert data[:6] == b"\x7fELF\x02\x01" and data[18:20] == b"\x3e\x00"
    write_json(RESULTS / f"build/{role}-artifacts.json", artifacts)
    write_json(RESULTS / f"build/{role}-executable.json", {"path": str(binary), "bytes": len(data),
        "sha256": sha(data), "abi": "ELF64 little-endian EM_X86_64", "requested_profile": "bench", "artifact": matched})
    return binary


def compare():
    files = ("owned.json", "debug.txt", "placements.json", "source.vue", "status.json")
    rows = {}
    for name in files:
        before = (RESULTS / "observations/base" / name).read_bytes()
        after = (RESULTS / "observations/head" / name).read_bytes()
        rows[name] = {"identical": before == after, "base": {"bytes": len(before), "sha256": sha(before)},
            "head": {"bytes": len(after), "sha256": sha(after)}}
    binaries = {role: json.loads((RESULTS / f"build/{role}-executable.json").read_text()) for role in ("base", "head")}
    before = (RESULTS / "observations/base/owned.json").read_bytes()
    after = (RESULTS / "observations/head/owned.json").read_bytes()
    proposed = (RESULTS / "inputs/proposed-companion-owned.json").read_bytes()
    companion = {"bytes": len(proposed), "sha256": sha(proposed),
        "base_identical": before == proposed, "head_identical": after == proposed,
        "provenance": PIN["companion_authority"]}
    for name, left, right in (("qualified-vs-final", before, after),
            ("qualified-vs-proposed-companion", before, proposed), ("final-vs-proposed-companion", after, proposed)):
        diff = "".join(difflib.unified_diff(left.decode().splitlines(keepends=True),
            right.decode().splitlines(keepends=True), fromfile=name.split("-vs-")[0], tofile=name.split("-vs-")[1]))
        dest = RESULTS / "comparison" / (name + ".diff")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(diff)
    write_json(RESULTS / "comparison/complete-result.json", {"fields": rows, "executables": binaries,
        "proposed_companion": companion,
        "scope": "Exact complete public descriptor JSON, Debug, source and borrowed-storage witnesses; qualified == final == proposed companion required. No normalization or timing."})
    assert binaries["base"]["sha256"] != binaries["head"]["sha256"], "equal binaries invalidate custody"
    assert all(row["identical"] for row in rows.values()), rows
    assert before == after == proposed, companion
    value = json.loads((RESULTS / "observations/head/owned.json").read_bytes())
    assert value["filename"] == "" and value["source"].encode() == (HERE / "authority.vue").read_bytes()
    assert len(value["variants"]) == 3 and len(value["styles"]) == 1 and value["scriptSetup"]
    assert len(value["metadata"]["tags"]) == 3 and value["metadata"]["component"] == "./MuseaBadge.vue"
    assert all(variant["loc"] is not None and variant["args"] == {} for variant in value["variants"])
    assert value["scriptSetup"]["loc"] is not None and value["styles"][0]["loc"] is not None


def canonical(status):
    log = (RESULTS / "canonical/gate.log").read_text()
    executions = re.findall(r"Running\s+benches/davinci_art\.rs\s+\(([^\n]+)\)", log)
    binaries = []
    for value in executions:
        path = owned_executable("candidate", value)
        binaries.append({"path": str(path), "bytes": path.stat().st_size, "sha256": sha(path.read_bytes())})
    reports = {}
    for path in sorted((WORKSPACE / "candidate/tools/benchmarks/results/davinci").glob("*.json")):
        dest = RESULTS / "canonical/reports" / path.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, dest)
        reports[path.stem] = json.loads(path.read_bytes())
    write_json(RESULTS / "canonical/status.json", {"actual_exit_status": status,
        "combined_ten_passed": status == 0, "qualification_blocked": status != 0,
        "actual_producers_this_run": list(ART_IDS), "authenticated_reused_reports": [p["id"] for p in SEVEN],
        "report_ids": sorted(reports), "executed_art_binaries": binaries,
        "fail_lines": [line for line in log.splitlines() if line.startswith("FAIL ")],
        "scope": "Three fresh guarded Art producers plus seven explicitly reused reports; not a claim all ten producers reran."})
    assert len(binaries) == 1, "actual Art producer executable required"
    assert set(reports) == set(ALL_IDS), "all ten raw reports required"
    for pin in SEVEN:
        name = pin["id"] + ".json"
        assert (RESULTS / "canonical/reports" / name).read_bytes() == (RESULTS / "reused/reports" / name).read_bytes()
    if status == 0:
        assert "breaches=0" in log and "alloc_gated=10 registered=10" in log


def finalize():
    states = {}
    for role in ("base", "head", "candidate"):
        if not (WORKSPACE / role / ".git").exists():
            continue
        states[role] = {"head": git(role, "rev-parse", "HEAD").decode().strip(),
            "tracked_diff": git(role, "diff", "--stat", "HEAD", "--").decode(),
            "status": git(role, "status", "--porcelain", "--untracked-files=all").decode(),
            "lock_sha256_after": sha((WORKSPACE / role / "Cargo.lock").read_bytes())}
    write_json(RESULTS / "custody/final-states.json", states)
    write_json(RESULTS / "receipt-sha256.json", {str(path.relative_to(RESULTS)): sha(path.read_bytes())
        for path in sorted(RESULTS.rglob("*")) if path.is_file() and path != RESULTS / "receipt-sha256.json"})


if __name__ == "__main__":
    command = sys.argv[1]
    if command == "prepare": prepare()
    elif command == "reuse": reuse()
    elif command == "executable": print(executable(sys.argv[2]))
    elif command == "compare": compare()
    elif command == "canonical": canonical(int(sys.argv[2]))
    elif command == "finalize": finalize()
    else: raise ValueError(command)
