#!/usr/bin/env python3
"""Diagnostic custody and direct byte comparison; no performance inference."""
import difflib
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tomllib

HERE = Path(__file__).resolve().parent
WORKSPACE = Path(os.environ.get("GITHUB_WORKSPACE", Path.cwd())).resolve()
RESULTS = WORKSPACE / "results"
PINS = json.loads((HERE / "pinned-inputs.json").read_text())
ROLES = ("qualified", "current", "fix")
EXAMPLE = "davinci/vize_l1_to_l2/examples/allocation_emitter_observer.rs"
EMITTER_IDS = (
    "s1_to_s2_emit_von_two_per_bucket",
    "s1_to_s2_emit_p2_11_dom_surface",
    "s1_to_s2_emit_helper_rich_large",
)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, indent=2) + "\n")


def git(source, *args):
    return subprocess.check_output(["git", "-C", str(source), *args])


def tree(source):
    entries = {}
    for entry in git(source, "ls-tree", "-rz", "HEAD").split(b"\0"):
        if entry:
            metadata, path = entry.split(b"\t", 1)
            entries[path.decode()] = metadata.decode()
    return entries


def raw_input(source, pin):
    data = (source / pin["source"]).read_bytes()
    if "constant" in pin:
        pattern = rb"const\s+" + pin["constant"].encode() + rb':\s*&str\s*=\s*r(#+)"(.*?)"\1\s*;'
        matches = list(re.finditer(pattern, data, re.S))
        assert len(matches) == 1, (pin["id"], "unique raw literal")
        data = matches[0].group(2)
    assert len(data) == pin["rawBytes"], (pin["id"], len(data))
    assert sha(data) == pin["sha256"], (pin["id"], sha(data))
    return data


def target(role):
    return Path(os.environ["RUNNER_TEMP"]) / (
        f'allocation-proof-{os.environ["GITHUB_RUN_ID"]}-'
        f'{os.environ["GITHUB_RUN_ATTEMPT"]}-{role}'
    )


def owned_executable(role, value):
    path = Path(value)
    if not path.is_absolute():
        path = WORKSPACE / role / path
    path = path.resolve(strict=True)
    owned = target(role).resolve(strict=True)
    assert path.is_relative_to(owned), (role, "executable outside owned target", str(path))
    assert path.is_file() and os.access(path, os.X_OK), (role, str(path))
    return path


def artifacts(role):
    result = []
    for line in (RESULTS / f"build/{role}.jsonl").read_text().splitlines():
        try:
            message = json.loads(line)
        except json.JSONDecodeError:
            continue
        if message.get("reason") == "compiler-artifact":
            result.append({key: message[key] for key in (
                "package_id", "target", "profile", "features", "filenames", "executable", "fresh")})
    return result


def executable(role):
    messages = artifacts(role)
    example = (WORKSPACE / role / EXAMPLE).resolve(strict=True)
    candidates = []
    for message in messages:
        if message["target"]["name"] != "allocation_emitter_observer":
            continue
        source = Path(message["target"]["src_path"])
        if not source.is_absolute():
            source = WORKSPACE / role / source
        if source.resolve(strict=True) == example and message["executable"]:
            candidates.append(message)
    assert len(candidates) == 1, (role, "unique matching observer artifact", len(candidates))
    message = candidates[0]
    binary = owned_executable(role, message["executable"])
    data = binary.read_bytes()
    assert data[:6] == b"\x7fELF\x02\x01", "ELF64 little-endian"
    assert data[18:20] == b"\x3e\x00", "EM_X86_64"
    write_json(RESULTS / f"build/{role}-artifacts.json", messages)
    write_json(RESULTS / f"build/{role}-executable.json", {
        "path": str(binary), "bytes": len(data), "sha256": sha(data),
        "abi": "ELF64 little-endian EM_X86_64", "requested_profile": "bench",
        "matched_compiler_artifact": message})
    return binary


def source_custody(role):
    source = WORKSPACE / role
    expected = os.environ[role.upper() + "_SHA"]
    assert git(source, "rev-parse", "HEAD").decode().strip() == expected
    assert not git(source, "status", "--porcelain", "--untracked-files=all")
    subprocess.run(["git", "-C", str(source), "diff", "--quiet", "HEAD", "--"], check=True)
    record = {"head": expected, "files": {}, "inputs": {}, "target": str(target(role))}
    paths = ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml", ".cargo/config.toml",
             "davinci/vize_l1_to_l2/Cargo.toml", "crates/vize_patina/Cargo.toml",
             "tools/benchmarks/crates/davinci_harness/Cargo.toml",
             "davinci/vize_l1_to_l2/benches/davinci_storage.rs",
             "crates/vize_patina/benches/davinci_markup.rs",
             "docs/davinci/plan/budgets.toml"]
    for relative in paths:
        data = (source / relative).read_bytes()
        record["files"][relative] = {"bytes": len(data), "sha256": sha(data),
            "git_blob_oid": git(source, "rev-parse", "HEAD:" + relative).decode().strip()}
        dest = RESULTS / "custody" / role / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    manifest = tomllib.loads((source / "Cargo.toml").read_text())
    crate = tomllib.loads((source / "davinci/vize_l1_to_l2/Cargo.toml").read_text())
    record["declared_profiles"] = manifest.get("profile", {})
    record["declared_observer_crate_features"] = crate.get("features", {})
    for pin in PINS:
        data = raw_input(source, pin)
        dest = RESULTS / "inputs" / role / (pin["id"] + ".vue")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        record["inputs"][pin["id"]] = {"bytes": len(data), "sha256": sha(data)}
    assert not target(role).exists(), (role, "fresh independent target")
    target(role).mkdir()
    (target(role) / ".allocation-proof-owned").write_text(expected + "\n")
    write_json(RESULTS / f"custody/{role}-source.json", record)
    return record


def prepare():
    RESULTS.mkdir(exist_ok=True)
    assert git(WORKSPACE / "driver", "rev-parse", "HEAD").decode().strip() == os.environ["DRIVER_SHA"]
    for key in ("RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "CARGO_BUILD_TARGET"):
        assert not os.environ.get(key), (key, "unexpected wrapper or target override")
    records = {role: source_custody(role) for role in ROLES}
    current_tree, fix_tree = tree(WORKSPACE / "current"), tree(WORKSPACE / "fix")
    changed = [path for path in current_tree.keys() | fix_tree.keys()
               if current_tree.get(path) != fix_tree.get(path)]
    batch = "crates/vize_patina/src/markup/batch.rs"
    assert changed == [batch], changed
    before = (WORKSPACE / "current" / batch).read_bytes()
    after = (WORKSPACE / "fix" / batch).read_bytes()
    old = b"directives: SmallVec<[&'r RankedMarkupRule<'r>; 8]>"
    new = b"directives: SmallVec<[&'r RankedMarkupRule<'r>; 16]>"
    assert before.count(old) == 1 and before.replace(old, new) == after
    storage = "davinci/vize_l1_to_l2/benches/davinci_storage.rs"
    assert records["qualified"]["files"][storage] == records["current"]["files"][storage]
    verified_paths = json.loads((HERE / "qualified-path-metadata.json").read_text())
    assert verified_paths["qualified_sha"] == os.environ["QUALIFIED_SHA"]
    for pin in verified_paths["paths"]:
        actual = git(WORKSPACE / "qualified", "rev-parse", "HEAD:" + pin["path"]).decode().strip()
        assert actual == pin["git_blob_oid"], (pin["path"], "qualified metadata blob mismatch")
    canonical = WORKSPACE / "fix/.github/scripts/workflows/full-qualification/davinci-allocation-gate.sh"
    canonical_data = canonical.read_bytes()
    records["fix"]["canonical_script_sha256"] = sha(canonical_data)
    (RESULTS / "custody/canonical-allocation-gate.sh").write_bytes(canonical_data)
    assert not list((WORKSPACE / "fix/tools/benchmarks/results/davinci").glob("*.json"))
    observer = (HERE / "observer.rs").read_bytes()
    for role in ("qualified", "current"):
        dest = WORKSPACE / role / EXAMPLE
        assert not dest.exists()
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(observer)
        assert git(WORKSPACE / role, "status", "--porcelain", "--untracked-files=all").decode().strip() == "?? " + EXAMPLE
        records[role]["observer_sha256"] = sha(dest.read_bytes())
    write_json(RESULTS / "custody/sources.json", records)
    env_keys = ["RUSTUP_TOOLCHAIN", "RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "CARGO_BUILD_JOBS",
                "CARGO_INCREMENTAL", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER",
                "VIZE_RUSTC_FRONTEND_JOBS", "GITHUB_RUN_ID", "GITHUB_RUN_ATTEMPT", "DRIVER_SHA"]
    versions = {}
    commands = {"rustc": ["rustc", "-Vv"], "cargo": ["cargo", "-Vv"],
                "rust_script": ["rust-script", "--version"], "kernel": ["uname", "-a"],
                "cpu": ["lscpu"], "python": ["python3", "--version"],
                "linker": [str(Path(os.environ["RUNNER_TEMP"]) / "wild-install/wild"), "--version"]}
    for name, command in commands.items():
        versions[name] = subprocess.check_output(command, text=True)
    assert "rustc 1.100.0 " in versions["rustc"]
    assert "host: x86_64-unknown-linux-gnu" in versions["rustc"]
    assert "0.9.0" in versions["linker"]
    config = Path.home() / ".cargo/config.toml"
    if config.exists():
        (RESULTS / "custody/host-cargo-config.toml").write_bytes(config.read_bytes())
    write_json(RESULTS / "custody/environment.json", {"versions": versions,
               "env": {key: os.environ.get(key) for key in env_keys},
               "driver_files": {str(p.relative_to(HERE)): sha(p.read_bytes()) for p in HERE.iterdir() if p.is_file()},
               "workflow_sha256": sha((WORKSPACE / "driver/.github/workflows/03-criterion.yml").read_bytes())})


def observation(role):
    observations = [json.loads(line) for line in (RESULTS / f"observations/{role}.jsonl").read_text().splitlines()]
    assert len(observations) == len(EMITTER_IDS)
    summary = {}
    for bench_id, observation in zip(EMITTER_IDS, observations):
        assert Path(observation["input_path"]).name == bench_id + ".vue"
        directory = RESULTS / "observations" / role / bench_id
        directory.mkdir(parents=True, exist_ok=True)
        fields = {}
        for field in ("preamble", "code"):
            data = observation[field].encode("utf-8")
            (directory / (field + ".js")).write_bytes(data)
            fields[field] = {"bytes": len(data), "sha256": sha(data)}
        full_output = (observation["preamble"] + observation["code"]).encode("utf-8")
        (directory / "full_output.js").write_bytes(full_output)
        fields["full_output"] = {"bytes": len(full_output), "sha256": sha(full_output),
            "composition": "preamble bytes followed by code bytes; no inserted bytes"}
        counts = {key: observation[key] for key in (
            "parse_error_count", "lowering_diagnostic_count", "op_count", "scope_count")}
        assert all(isinstance(count, int) and count >= 0 for count in counts.values())
        summary[bench_id] = {"fields": fields, "counts": counts}
    custody = json.loads((RESULTS / f"build/{role}-executable.json").read_text())
    binary = owned_executable(role, custody["path"])
    assert sha(binary.read_bytes()) == custody["sha256"], (role, "executed observer changed")
    write_json(RESULTS / f"observations/{role}-summary.json", summary)


def compare():
    binaries = {role: json.loads((RESULTS / f"build/{role}-executable.json").read_text())
                for role in ("qualified", "current")}
    assert binaries["qualified"]["sha256"] != binaries["current"]["sha256"], "observer binary identity collision invalidates custody"
    summary = {}
    for bench_id in EMITTER_IDS:
        row = {}
        for field in ("preamble", "code", "full_output"):
            relative = Path(bench_id) / (field + ".js")
            before = (RESULTS / "observations/qualified" / relative).read_bytes()
            after = (RESULTS / "observations/current" / relative).read_bytes()
            row[field + "_identical"] = before == after
            if before != after:
                delta = "".join(difflib.unified_diff(before.decode().splitlines(keepends=True),
                    after.decode().splitlines(keepends=True), fromfile="qualified/" + str(relative),
                    tofile="current/" + str(relative)))
                destination = RESULTS / "comparison" / (bench_id + "-" + field + ".diff")
                destination.parent.mkdir(exist_ok=True)
                destination.write_text(delta)
        for role in ("qualified", "current"):
            row[role] = json.loads((RESULTS / f"observations/{role}-summary.json").read_text())[bench_id]
        row["counts_identical"] = row["qualified"]["counts"] == row["current"]["counts"]
        row["changed_counts"] = {key: {"qualified": value, "current": row["current"]["counts"][key]}
            for key, value in row["qualified"]["counts"].items()
            if value != row["current"]["counts"][key]}
        summary[bench_id] = row
    write_json(RESULTS / "comparison/complete-output-comparison.json", {
        "scope": "Direct UTF-8 bytes, no normalization, baseline refresh, or performance claim.",
        "distinct_executed_observer_binaries": True, "executables": binaries, "outputs": summary})


def running_bench_executables(log):
    binaries = {}
    pattern = r"Running\s+benches/(davinci_storage|davinci_markup|davinci_art)\.rs\s+\(([^\n]+)\)"
    for match in re.finditer(pattern, log):
        name, value = match.groups()
        path = owned_executable("fix", value)
        data = path.read_bytes()
        assert name not in binaries, (name, "duplicate executed bench")
        binaries[name] = {"path": str(path), "sha256": sha(data), "bytes": len(data),
            "cargo_running_line": match.group(0)}
    return binaries


def canonical(status):
    directory = RESULTS / "canonical"
    reports = WORKSPACE / "fix/tools/benchmarks/results/davinci"
    copied = {}
    for path in sorted(reports.glob("*.json")):
        dest = directory / "reports" / path.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, dest)
        copied[path.stem] = json.loads(path.read_text())
    log = (directory / "gate.log").read_text()
    binaries = running_bench_executables(log)
    for package in ("vize_l1_to_l2", "vize_patina"):
        result = subprocess.run(["cargo", "tree", "--locked", "-p", package, "-e", "features"],
            cwd=WORKSPACE / "fix", capture_output=True, text=True)
        (directory / (package + "-features.txt")).write_text(result.stdout + result.stderr)
    complete = set(p["id"] for p in PINS) <= copied.keys()
    write_json(directory / "status.json", {
        "actual_exit_status": status, "canonical_gate_passed": status == 0,
        "qualification_blocked": status != 0, "complete_seven_reports": complete,
        "patina_expected_restored": copied.get("patina_jsx_markup_one_root", {}).get("allocs") == 0
            and copied.get("patina_s2_markup_one_root", {}).get("allocs") == 7,
        "fail_lines": [line for line in log.splitlines() if line.startswith("FAIL ")],
        "musea_reports": [name for name in copied if name.startswith("musea_")],
        "musea_scope": "Canonical && tail only; no separate optional producer rerun.",
        "executables": binaries})
    if complete:
        assert {"davinci_storage", "davinci_markup"} <= binaries.keys(), "complete reports need both actual executed binary receipts"


def finalize():
    RESULTS.mkdir(exist_ok=True)
    states = {}
    for role in ROLES:
        source = WORKSPACE / role
        if not (source / ".git").exists():
            continue
        states[role] = {"head": git(source, "rev-parse", "HEAD").decode().strip(),
            "status": git(source, "status", "--porcelain", "--untracked-files=all").decode(),
            "tracked_diff": git(source, "diff", "--stat", "HEAD", "--").decode()}
        if (source / "Cargo.lock").exists():
            states[role]["lock_sha256_after"] = sha((source / "Cargo.lock").read_bytes())
    write_json(RESULTS / "custody/final-states.json", states)
    write_json(RESULTS / "receipt-sha256.json", {str(path.relative_to(RESULTS)): sha(path.read_bytes())
        for path in sorted(RESULTS.rglob("*")) if path.is_file() and path.name != "receipt-sha256.json"})
    summary = ["## Allocation diagnostic receipt", "", "No performance comparison or baseline refresh.", ""]
    canonical_path = RESULTS / "canonical/status.json"
    summary += [json.dumps(json.loads(canonical_path.read_text()), indent=2)
                if canonical_path.exists() else "Canonical gate did not reach a completed receipt."]
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
            stream.write("\n".join(summary) + "\n")


if __name__ == "__main__":
    command = sys.argv[1]
    if command == "prepare":
        prepare()
    elif command == "observation":
        observation(sys.argv[2])
    elif command == "executable":
        print(executable(sys.argv[2]))
    elif command == "compare":
        compare()
    elif command == "canonical":
        canonical(int(sys.argv[2]))
    elif command == "finalize":
        finalize()
    else:
        raise ValueError(command)
