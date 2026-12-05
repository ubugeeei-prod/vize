#!/usr/bin/env python3
"""Exact DOM correctness and allocation contract observations; no speed claim."""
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
CONTROLS = json.loads((HERE / "controls.json").read_text())
ROLES = ("base", "head", "candidate")
EXAMPLE = "davinci/vize_l1_to_l2/examples/dom_buffer_growth_observer.rs"
IDS = ("s1_to_s2_emit_von_two_per_bucket", "s1_to_s2_emit_p2_11_dom_surface",
       "s1_to_s2_emit_helper_rich_large", *(c["id"] for c in CONTROLS))
TEXT_FIELDS = ("preamble", "code", "assembled", "standalone_map", "merged_map",
               "links_json", "composed_json", "merged_links_json")
VALUE_FIELDS = ("sections", "helpers", "links", "composed", "merged_links", "unicode_positions",
                "parse_error_count", "lowering_diagnostic_count", "op_count", "scope_count")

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
        f'dom-buffer-growth-{os.environ["GITHUB_RUN_ID"]}-'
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
        if message["target"]["name"] != "dom_buffer_growth_observer":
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

def running_bench_executables(log):
    binaries = {}
    pattern = r"Running\s+benches/(davinci_storage|davinci_markup|davinci_art)\.rs\s+\(([^\n]+)\)"
    for match in re.finditer(pattern, log):
        name, value = match.groups()
        path = owned_executable("candidate", value)
        data = path.read_bytes()
        assert name not in binaries, (name, "duplicate executed bench")
        binaries[name] = {"path": str(path), "sha256": sha(data), "bytes": len(data),
            "cargo_running_line": match.group(0)}
    return binaries

def control_input(source, control):
    data = (HERE / control["file"]).read_bytes()
    assert len(data) == control["rawBytes"] and sha(data) == control["sha256"]
    origin = (source / control["source"]).read_bytes()
    assert sha(origin) == control["source_sha256"], control["id"]
    selector = control["origin"]
    if selector["kind"] == "rust-raw-literal":
        assert len([m for m in re.findall(rb'r#"(.*?)"#', origin, re.S) if m == data]) == 1
    else:
        rows = json.loads(origin)[selector["collection"]]
        row = next(row for row in rows if row["id"] == selector["case_id"])
        assert row[selector["field"]].encode() == data
    return data


def source_custody(role):
    source = WORKSPACE / role
    expected = os.environ["BASE_SHA" if role == "base" else "HEAD_SHA"]
    assert git(source, "rev-parse", "HEAD").decode().strip() == expected
    assert not git(source, "status", "--porcelain", "--untracked-files=all")
    record = {"head": expected, "files": {}, "inputs": {}, "target": str(target(role))}
    paths = ["Cargo.toml", "Cargo.lock", "rust-toolchain.toml", ".cargo/config.toml",
        "davinci/vize_l1_to_l2/Cargo.toml", "davinci/vize_l4/Cargo.toml", "crates/vize_patina/Cargo.toml",
        "tools/benchmarks/crates/davinci_harness/Cargo.toml", "docs/davinci/plan/budgets.toml",
        ".github/scripts/workflows/full-qualification/davinci-allocation-gate.sh"]
    for relative in paths:
        data = (source / relative).read_bytes()
        record["files"][relative] = {"bytes": len(data), "sha256": sha(data),
            "git_blob_oid": git(source, "rev-parse", "HEAD:" + relative).decode().strip()}
        dest = RESULTS / "custody" / role / relative
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
    record["declared_profiles"] = tomllib.loads((source / "Cargo.toml").read_text()).get("profile", {})
    record["declared_features"] = tomllib.loads((source / "davinci/vize_l1_to_l2/Cargo.toml").read_text()).get("features", {})
    cases = [(pin["id"], raw_input(source, pin)) for pin in PINS]
    cases += [(c["id"], control_input(source, c)) for c in CONTROLS]
    for case_id, data in cases:
        dest = RESULTS / "inputs" / role / (case_id + ".vue")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        record["inputs"][case_id] = {"bytes": len(data), "sha256": sha(data)}
    assert not target(role).exists(), (role, "target must be initially absent")
    target(role).mkdir()
    (target(role) / ".allocation-proof-owned").write_text(expected + "\n")
    write_json(RESULTS / f"custody/{role}-source.json", record)
    return record


def prepare():
    RESULTS.mkdir(exist_ok=True)
    assert git(WORKSPACE / "driver", "rev-parse", "HEAD").decode().strip() == os.environ["DRIVER_SHA"]
    for key in ("RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "CARGO_BUILD_TARGET"):
        assert not os.environ.get(key), key
    records = {role: source_custody(role) for role in ROLES}
    before, after = tree(WORKSPACE / "base"), tree(WORKSPACE / "head")
    allowed = {"davinci/vize_l4/src/targets/dom/artifact/buf.rs",
        "davinci/vize_l4/src/targets/dom/artifact/buf/links.rs",
        "davinci/vize_l4/src/targets/dom/artifact/buf/tests.rs"}
    assert {p for p in before.keys() | after.keys() if before.get(p) != after.get(p)} == allowed
    assert after == tree(WORKSPACE / "candidate")
    for relative in records["base"]["files"]:
        assert records["base"]["files"][relative] == records["head"]["files"][relative]
        assert records["head"]["files"][relative] == records["candidate"]["files"][relative]
    assert not list((WORKSPACE / "candidate/tools/benchmarks/results/davinci").glob("*.json"))
    for role in ("base", "head"):
        dest = WORKSPACE / role / EXAMPLE
        assert not dest.exists()
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes((HERE / "observer.rs").read_bytes())
        assert git(WORKSPACE / role, "status", "--porcelain", "--untracked-files=all").decode().strip() == "?? " + EXAMPLE
        records[role]["observer_sha256"] = sha(dest.read_bytes())
    write_json(RESULTS / "custody/sources.json", records)
    commands = {"rustc": ["rustc", "-Vv"], "cargo": ["cargo", "-Vv"], "rust_script": ["rust-script", "--version"],
        "kernel": ["uname", "-a"], "cpu": ["lscpu"], "python": ["python3", "--version"],
        "linker": [str(Path(os.environ["RUNNER_TEMP"]) / "wild-install/wild"), "--version"]}
    versions = {name: subprocess.check_output(command, text=True) for name, command in commands.items()}
    assert "rustc 1.100.0 " in versions["rustc"] and "host: x86_64-unknown-linux-gnu" in versions["rustc"]
    assert "0.9.0" in versions["linker"]
    keys = ["BASE_SHA", "HEAD_SHA", "DRIVER_SHA", "RUSTUP_TOOLCHAIN", "RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS",
        "CARGO_BUILD_JOBS", "CARGO_INCREMENTAL", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "VIZE_RUSTC_FRONTEND_JOBS"]
    config = Path.home() / ".cargo/config.toml"
    if config.exists():
        (RESULTS / "custody/host-cargo-config.toml").write_bytes(config.read_bytes())
    write_json(RESULTS / "custody/environment.json", {"versions": versions,
        "env": {key: os.environ.get(key) for key in keys}, "driver_files": {
        str(p.relative_to(HERE)): sha(p.read_bytes()) for p in HERE.rglob("*") if p.is_file()},
        "workflow_sha256": sha((WORKSPACE / "driver/.github/workflows/03-criterion.yml").read_bytes())})


def observation(role):
    rows = [json.loads(line) for line in (RESULTS / f"observations/{role}.jsonl").read_text().splitlines()]
    assert len(rows) == len(IDS)
    summary = {}
    for case_id, row in zip(IDS, rows):
        assert Path(row["input_path"]).name == case_id + ".vue"
        assert row["parse_error_count"] == row["lowering_diagnostic_count"] == 0
        assert row["links"] and row["merged_links"]
        directory = RESULTS / "observations" / role / case_id
        directory.mkdir(parents=True, exist_ok=True)
        fields = {}
        for key in TEXT_FIELDS:
            data = row[key].encode()
            (directory / (key + ".txt")).write_bytes(data)
            fields[key] = {"bytes": len(data), "sha256": sha(data)}
        for key in ("standalone_map", "merged_map"):
            assert json.loads(row[key])["mappings"]
        witnesses = []
        control = next((c for c in CONTROLS if c["id"] == case_id), None)
        if control:
            assert row["unicode_positions"] == control["unicode_positions"]
            for position in control["unicode_positions"]:
                links = [{"index": i, "link": link} for i, link in enumerate(row["merged_links"])
                    if (link["authored_start"] <= position["byte_start"] and link["authored_end"] >= position["byte_end"])
                    or link["authored_start"] >= position["byte_end"]]
                assert links, (case_id, position, "no Unicode-spanning or following source link")
                witnesses.append({"position": position, "links": links})
        summary[case_id] = {"fields": fields, "values": {key: row[key] for key in VALUE_FIELDS},
            "capacities": row["capacities"], "unicode_witnesses": witnesses}
    custody = json.loads((RESULTS / f"build/{role}-executable.json").read_text())
    assert sha(owned_executable(role, custody["path"]).read_bytes()) == custody["sha256"]
    write_json(RESULTS / f"observations/{role}-summary.json", summary)


def compare():
    bins = {role: json.loads((RESULTS / f"build/{role}-executable.json").read_text()) for role in ("base", "head")}
    assert bins["base"]["sha256"] != bins["head"]["sha256"], "equal binaries invalidate custody"
    data = {role: json.loads((RESULTS / f"observations/{role}-summary.json").read_text()) for role in ("base", "head")}
    outputs = {}
    for case_id in IDS:
        left, right = data["base"][case_id], data["head"][case_id]
        row = {key + "_identical":
            (RESULTS / "observations/base" / case_id / (key + ".txt")).read_bytes() ==
            (RESULTS / "observations/head" / case_id / (key + ".txt")).read_bytes()
            for key in TEXT_FIELDS}
        row["values_identical"] = left["values"] == right["values"]
        row["base"] = left
        row["head"] = right
        outputs[case_id] = row
    von = "s1_to_s2_emit_von_two_per_bucket"
    caps = {role: data[role][von]["capacities"] for role in ("base", "head")}
    bound = {role: c["code_capacity"] <= c["code_bytes"] * 3 // 2 for role, c in caps.items()}
    result = {"outputs": outputs, "executables": bins, "von_capacities": caps, "von_bound": bound,
        "scope": "Direct fields/maps and ordered link serialization; no normalization, budget change, or timing claim."}
    write_json(RESULTS / "comparison/complete-comparison.json", result)
    assert all(all(row[key + "_identical"] for key in TEXT_FIELDS) and row["values_identical"] for row in outputs.values())
    assert bound == {"base": False, "head": True}, bound


def canonical(status):
    directory = RESULTS / "canonical"
    copied = {}
    for path in sorted((WORKSPACE / "candidate/tools/benchmarks/results/davinci").glob("*.json")):
        dest = directory / "reports" / path.name
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, dest)
        copied[path.stem] = json.loads(path.read_text())
    log = (directory / "gate.log").read_text()
    bins = running_bench_executables(log)
    complete = set(p["id"] for p in PINS) <= copied.keys()
    write_json(directory / "status.json", {"actual_exit_status": status, "canonical_gate_passed": status == 0,
        "qualification_blocked": status != 0, "complete_seven_reports": complete,
        "fail_lines": [line for line in log.splitlines() if line.startswith("FAIL ")],
        "musea_reports": [key for key in copied if key.startswith("musea_")], "executables": bins,
        "musea_scope": "Only the canonical unchanged && chain; no separate producer."})
    if complete:
        assert {"davinci_storage", "davinci_markup"} <= bins.keys()
    if status == 0:
        assert len([key for key in copied if key.startswith("musea_")]) == 3
        assert "davinci_art" in bins, "green canonical tail needs actual executed Musea binary custody"


def unit(status):
    directory = RESULTS / "unit"
    log = (directory / "regression.log").read_text()
    name = "rendered_event_body_bounds_spare_heap_without_changing_code"
    passed = bool(re.search(r"test result: ok\. 1 passed; 0 failed; 0 ignored;", log))
    executions = re.findall(r"Running unittests src/lib\.rs \(([^\n]+)\)", log)
    binaries = [{"path": str(owned_executable("candidate", path)),
        "sha256": sha(owned_executable("candidate", path).read_bytes())} for path in executions]
    write_json(directory / "status.json", {"actual_exit_status": status, "exact_one_passed": passed,
        "filter": name, "executables": binaries})
    assert status == 0 and passed and "running 1 test" in log and name in log and len(binaries) == 1


def unit_path():
    receipt = json.loads((RESULTS / "unit/status.json").read_text())
    assert receipt["actual_exit_status"] == 0 and receipt["exact_one_passed"]
    binary = receipt["executables"][0]
    path = owned_executable("candidate", binary["path"])
    assert sha(path.read_bytes()) == binary["sha256"]
    return path


def oracle(name, status):
    assert name in ("string_literal_tests", "newline_")
    binary = unit_path()
    log = (RESULTS / "unit" / (name + ".log")).read_text()
    passed = bool(re.search(r"test result: ok\. 3 passed; 0 failed; 0 ignored;", log))
    write_json(RESULTS / "unit" / (name + "-status.json"), {
        "filter": name, "actual_exit_status": status, "exact_three_passed": passed,
        "command": [str(binary), name, "--nocapture"], "executable_sha256": sha(binary.read_bytes())})
    assert status == 0 and passed and "running 3 tests" in log and name in log


def finalize():
    RESULTS.mkdir(exist_ok=True)
    states = {}
    for role in ROLES:
        source = WORKSPACE / role
        if not (source / ".git").exists():
            continue
        states[role] = {"head": git(source, "rev-parse", "HEAD").decode().strip(),
            "status": git(source, "status", "--porcelain", "--untracked-files=all").decode(),
            "tracked_diff": git(source, "diff", "--stat", "HEAD", "--").decode(),
            "lock_sha256_after": sha((source / "Cargo.lock").read_bytes())}
    write_json(RESULTS / "custody/final-states.json", states)
    write_json(RESULTS / "receipt-sha256.json", {str(p.relative_to(RESULTS)): sha(p.read_bytes())
        for p in sorted(RESULTS.rglob("*")) if p.is_file() and p.name != "receipt-sha256.json"})
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as stream:
            stream.write("## DOM buffer qualification\n\nNo speed claim or budget refresh.\n\n")
            for relative in ("canonical/status.json", "unit/status.json",
                    "unit/string_literal_tests-status.json", "unit/newline_-status.json"):
                p = RESULTS / relative
                stream.write(relative + "\n\n" + (p.read_text() if p.exists() else "Not reached.\n") + "\n")


if __name__ == "__main__":
    command = sys.argv[1]
    if command == "prepare": prepare()
    elif command == "executable": print(executable(sys.argv[2]))
    elif command == "observation": observation(sys.argv[2])
    elif command == "compare": compare()
    elif command == "canonical": canonical(int(sys.argv[2]))
    elif command == "unit": unit(int(sys.argv[2]))
    elif command == "unit_path": print(unit_path())
    elif command == "oracle": oracle(sys.argv[2], int(sys.argv[3]))
    elif command == "finalize": finalize()
    else: raise ValueError(command)
