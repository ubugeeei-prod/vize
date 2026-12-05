"""Whole-compile requested-map heap windows; no timing, RSS or shipping-size claim."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

BASE = "889a511e97570e98689ecac9e625e33b81a6fdbe"
HEAD = "004e50274f8016a6df43b0213067386d597e932c"
HEAD_TREE = "dd4c9bddad90ccf866d80304bea763666a894602"
FIXTURE_HASH = "2a324c180b777e07aefd3426bf1ea709b163534c2beda3df3e3b52e59be815c8"
INPUT_NAMES = [
    "components.tsrx", "mount/and.tsrx", "mount/attributes.tsrx", "mount/branches.tsrx",
    "mount/counter.tsrx", "mount/default.tsrx", "mount/directive.tsrx", "mount/dynamic.tsrx",
    "mount/empty-consumers.tsrx", "mount/empty-fragments.tsrx", "mount/empty.tsrx",
    "mount/loops.tsrx", "mount/map.tsrx", "mount/nested.tsrx", "mount/props.tsrx",
    "mount/returns.tsrx", "mount/shadow.tsrx", "mount/slots.tsrx", "mount/typed.tsrx",
    "mount/values.tsrx", "syntax-arrow-generic.tsrx", "syntax-asi.tsrx", "syntax-compare.tsrx",
    "syntax-empty-container.tsrx", "syntax-for-destructure.tsrx", "syntax-generic-tags.tsrx",
    "syntax-gt-text.tsrx", "syntax-template-literal-attr.tsrx", "syntax-trailing-semi-render.tsrx",
    "syntax-url-text.tsrx",
]
CONTROLS = [
    ["control-empty.tsrx", ""], ["control-expression.tsrx", "1"],
    ["control-directive.tsrx", "'x';"], ["control-unicode-directive.tsrx", "'雪';"],
    ["control-crlf-directive.tsrx", "'雪';\r\n1;"],
    ["control-hashbang.tsrx", "#!/usr/bin/env node\n1;"],
]
FIELDS = ["calls", "requestedBytes", "incrementalPeakBytes"]
CHANGED = [
    "davinci/vize_l4/src/lang/tsrx/dom.rs", "davinci/vize_l4/src/lang/tsrx/erase.rs",
    "davinci/vize_l4/src/targets/dom/module_links.rs",
    "davinci/vize_l4/src/write/document/partial.rs", "docs/davinci/plan/storage-inventory.tsv",
    "davinci/vize_l4/src/targets/dom/artifact/buf.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/links.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/recorded.rs",
    "davinci/vize_l4/src/targets/dom/artifact/links/static_tree.rs",
    "davinci/vize_l4/src/targets/dom/artifact/run.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/recorded_spans.rs",
    "davinci/vize_l4/src/targets/dom.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/preamble.rs",
    "davinci/vize_l4/src/targets/dom/render_capacity.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/preamble/capacity.rs",
    'crates/vize_atelier_core/src/codegen/source_map.rs',
    'crates/vize_atelier_sfc/src/module_map.rs',
]
SOURCES = [
    "davinci/vize_l0/src/string_builder/text_buf.rs",
    "davinci/vize_l4/src/lang/tsrx/dom.rs", "davinci/vize_l4/src/targets/dom/module_links.rs",
    "davinci/vize_l4/src/write.rs", "davinci/vize_l4/src/write/document/partial.rs",
    "davinci/vize_l4/src/write/tests.rs", "docs/davinci/plan/storage-inventory.tsv",
    "Cargo.toml", "Cargo.lock", ".cargo/config.toml",
    "davinci/vize_l4/src/lang/tsrx.rs",
    "davinci/vize_l4/src/write/document.rs", "davinci/vize_l4/src/write/source_map/partial.rs",
    "davinci/vize_l0/src/js_string.rs", "davinci/vize_l4/src/targets/dom/artifact/run.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/recorded.rs",
    "davinci/vize_l4/src/lang/tsrx/erase.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/links.rs",
    "davinci/vize_l4/src/targets/dom/artifact/links/static_tree.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/recorded_spans.rs",
    "davinci/vize_l4/src/targets/dom.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/preamble.rs",
    'crates/vize_atelier_core/src/codegen/source_map.rs',
    'crates/vize_atelier_sfc/src/module_map.rs',
]
HEAD_SOURCES = [
    "davinci/vize_l4/src/targets/dom/render_capacity.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/preamble/capacity.rs",
]

ALLOCATOR = "tools/benchmarks/scripts/content-mapper-normalize-alloc.rs.txt"
ALLOCATOR_HASH = "f5b126d4dc54a930e7b0c1877934887b2df5cab6cdb9f625bef9e4d22ba25e59"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def validate(row, name, phase):
    assert set(row) == set(FIELDS + ["name", "phase", "eraseTypes", "initialLiveBytes", "absolutePeakBytes"])
    assert (row["name"], row["phase"], row["eraseTypes"]) == (name, phase, False)
    assert row["eraseTypes"] is False
    for key in FIELDS + ["initialLiveBytes", "absolutePeakBytes"]:
        assert type(row[key]) is int and row[key] >= 0
    assert all(row[key] > 0 for key in FIELDS), "missing or zero actual requested-map allocation counters"
    assert row["absolutePeakBytes"] - row["initialLiveBytes"] == row["incrementalPeakBytes"]
    assert row["requestedBytes"] >= row["incrementalPeakBytes"]


def deltas(before, after):
    return {field: after[field] - before[field] for field in FIELDS}


def positive_cells(name, phase, delta):
    return [{"name": name, "phase": phase, "field": field, "delta": value}
            for field, value in delta.items() if value > 0]


def reject_growth(failures):
    assert not failures, f"requested-map native allocations regressed in {len(failures)} cells; all windows retained"


def self_test():
    valid = {"name": "a", "phase": "cold", "eraseTypes": False,
             "initialLiveBytes": 100, "absolutePeakBytes": 112,
             "incrementalPeakBytes": 12, "calls": 3, "requestedBytes": 20}
    validate(valid, "a", "cold")
    invalid = [{key: value for key, value in valid.items() if key != "calls"},
               {**valid, "calls": 0}, {**valid, "incrementalPeakBytes": 11},
               {**valid, "name": "foreign"}, {**valid, "requestedBytes": "20"}]
    for row in invalid:
        try:
            validate(row, "a", "cold")
        except (AssertionError, KeyError):
            continue
        raise AssertionError("invalid actual allocation window admitted")
    reject_growth([])
    for field in FIELDS:
        after = {**valid, field: valid[field] + 1}
        if field == "incrementalPeakBytes":
            after["absolutePeakBytes"] += 1
        validate(after, "a", "cold")
        failures = positive_cells("a", "cold", deltas(valid, after))
        assert failures == [{"name": "a", "phase": "cold", "field": field, "delta": 1}]
        try:
            reject_growth(failures)
        except AssertionError:
            continue
        raise AssertionError("positive allocation growth was not rejected")
    print("five invalid-window controls and three production growth-rejection controls passed")


def main():
    base, head, out = [Path(value).resolve() for value in sys.argv[1:4]]
    out.mkdir(parents=True, exist_ok=False)
    raw = out / "raw"
    raw.mkdir()

    def command(label, args, cwd=None, env=None, timeout=180):
        try:
            result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, timeout=timeout)
        except subprocess.TimeoutExpired as error:
            (raw / f"{label}.stdout").write_bytes(error.stdout or b"")
            (raw / f"{label}.stderr").write_bytes(error.stderr or b"")
            (raw / f"{label}.status.json").write_text(json.dumps({"argv": args, "timeout": timeout}))
            raise
        (raw / f"{label}.stdout").write_bytes(result.stdout)
        (raw / f"{label}.stderr").write_bytes(result.stderr)
        (raw / f"{label}.status.json").write_text(json.dumps({"argv": args, "returncode": result.returncode}))
        assert result.returncode == 0, f"{label}: {result.stderr.decode(errors='replace')}"
        return result.stdout

    driver = Path(__file__).resolve()
    driver_root = driver.parent
    driver_sha = command("driver-head", ["git", "-C", str(driver_root), "rev-parse", "HEAD"]).decode().strip()
    assert driver_sha == os.environ["GITHUB_WORKFLOW_SHA"]
    own = {}
    for name in ["observe.py", "harness.rs"]:
        blob = command("driver-" + name, ["git", "-C", str(driver_root), "show", f"{driver_sha}:tools/benchmarks/observations/tsrx-requested-maps/{name}"])
        assert blob == (driver_root / name).read_bytes()
        own[name] = sha(blob)
    toolchain = command("rustc", ["rustc", "-Vv"]).decode()
    assert re.search(r"^release: 1\.100\.0$", toolchain, re.M)
    assert re.search(r"^host: x86_64-unknown-linux-gnu$", toolchain, re.M)
    cargo = command("cargo", ["cargo", "-Vv"]).decode()
    assert re.search(r"^release: 1\.100\.0$", cargo, re.M)
    command("uname", ["uname", "-a"])
    command("clang", ["clang", "--version"])
    command("packages", ["dpkg-query", "-W", "libc6", "binutils"])
    assert not os.environ.get("RUSTFLAGS") and not os.environ.get("CARGO_ENCODED_RUSTFLAGS")
    manifest = {"base": BASE, "head": HEAD, "headTree": HEAD_TREE, "driver": driver_sha,
                "driverSources": own, "toolchain": toolchain, "cargo": cargo, "profile": "ci-opt",
                "options": {"target": "dom", "sourceMap": True, "eraseTypes": False},
                "scope": "paired native whole-compile requested heap windows; no timing, RSS or shipping-size claim",
                "sources": [], "binaries": {}, "compilerCommands": {}, "targets": {},
                "finalCustodyVerified": False}
    roots = {"base": base, "head": head}
    for side, root in roots.items():
        expected = BASE if side == "base" else HEAD
        assert command(side + "-head", ["git", "-C", str(root), "rev-parse", "HEAD"]).decode().strip() == expected
        manifest[side + "Tree"] = command(side + "-tree", ["git", "-C", str(root), "rev-parse", "HEAD^{tree}"]).decode().strip()
        assert command(side + "-clean", ["git", "-C", str(root), "status", "--porcelain"]).strip() == b""
        for index, filename in enumerate(SOURCES + (HEAD_SOURCES if side == "head" else [])):
            blob = command(f"{side}-source-{index:02}", ["git", "-C", str(root), "show", f"{expected}:{filename}"])
            assert blob == (root / filename).read_bytes()
            target = out / "sources" / side / filename
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(blob)
            manifest["sources"].append({"side": side, "path": filename, "sha256": sha(blob)})
    manifest["baseAbsentSources"] = HEAD_SOURCES
    for index, filename in enumerate(HEAD_SOURCES):
        assert not command(f"base-capacity-absent-{index:02}", ["git", "-C", str(base), "ls-tree", "--name-only", BASE, "--", filename]).strip()
        assert not (base / filename).exists() and not (base / filename).is_symlink()
    assert command("head-tree", ["git", "-C", str(head), "rev-parse", "HEAD^{tree}"]).decode().strip() == HEAD_TREE
    command("base-fetch", ["git", "-C", str(head), "fetch", "--depth=1", "origin", BASE])
    changed = command("source-diff", ["git", "-C", str(head), "diff", "--name-only", BASE, HEAD]).decode().splitlines()
    assert set(changed) == set(CHANGED)
    for filename in ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", ALLOCATOR]:
        assert (base / filename).read_bytes() == (head / filename).read_bytes()
    inputs = []
    assert len(INPUT_NAMES) == len(set(INPUT_NAMES)) == 30
    for index, name in enumerate(INPUT_NAMES):
        filename = "tests/_fixtures/tsrx/" + name
        before = command(f"base-input-{index:02}", ["git", "-C", str(base), "show", f"{BASE}:{filename}"])
        after = command(f"head-input-{index:02}", ["git", "-C", str(head), "show", f"{HEAD}:{filename}"])
        assert before == after
        inputs.append([name, after.decode()])
    assert sha(json.dumps(inputs, ensure_ascii=False, separators=(",", ":")).encode()) == FIXTURE_HASH
    inputs += CONTROLS
    assert len(inputs) == len({name for name, _ in inputs}) == 36
    input_file = out / "inputs.json"
    input_file.write_text(json.dumps(inputs, ensure_ascii=False) + "\n")
    manifest["inputSha256"] = sha(input_file.read_bytes())
    allocator = (head / ALLOCATOR).read_bytes()
    assert sha(allocator) == ALLOCATOR_HASH
    manifest["allocatorSha256"] = ALLOCATOR_HASH
    witnesses = {}
    for side, root in roots.items():
        directory = root / "davinci/vize_l4/examples/tsrx_requested_map_observer"
        assert not directory.exists()
        directory.mkdir(parents=True)
        (directory / "main.rs").write_bytes((driver_root / "harness.rs").read_bytes())
        (directory / "allocations.rs").write_bytes(allocator)
        target = out / ("target-" + side)
        assert not target.exists()
        manifest["targets"][side] = str(target)
        env = {**os.environ, "CARGO_TARGET_DIR": str(target), "CARGO_INCREMENTAL": "0",
               "CARGO_TERM_COLOR": "never"}
        args = ["cargo", "rustc", "--verbose", "--locked", "--profile", "ci-opt", "-p", "vize_l4",
                "--features", "typescript", "--example", "tsrx_requested_map_observer", "--",
                "--check-cfg=cfg(tsrx_observe_alloc)", "--cfg=tsrx_observe_alloc"]
        (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        command(side + "-build", args, cwd=root, env=env, timeout=900)
        original_stderr = (raw / f"{side}-build.stderr").read_text()
        lines = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", original_stderr).splitlines()
        commands = [line for line in lines if "Running " in line and "--crate-name tsrx_requested_map_observer" in line]
        assert len(commands) == 1
        actual = commands[0]
        assert all(flag in actual for flag in ["opt-level=3", "lto=thin", "codegen-units=16", "linker=clang", 'feature="typescript"'])
        assert re.search(r"--cfg(?:=| )tsrx_observe_alloc", actual)
        manifest["compilerCommands"][side] = actual
        binary = out / (side + "-allocations")
        shutil.copyfile(target / "ci-opt/examples/tsrx_requested_map_observer", binary)
        binary.chmod(0o755)
        assert binary.read_bytes().startswith(b"\x7fELF")
        manifest["binaries"][side] = sha(binary.read_bytes())
        symbols = command(side + "-symbols", ["nm", "--print-size", "--size-sort", "--demangle", str(binary)]).decode()
        matches = [line for line in symbols.splitlines()
                   if "vize_l4::write::document::partial::Mapped" in line
                   and re.search(r"(?:Mapped::|Mapped>::)push_str(?:\.llvm\.[0-9]+)?$", line)]
        assert len(matches) == 1
        start, length, _kind, _name = matches[0].split(maxsplit=3)
        assert int(length, 16) > 0
        assembly = command(side + "-changed-function", ["objdump", "--disassemble", "--demangle", f"--start-address=0x{start}", f"--stop-address=0x{int(start, 16) + int(length, 16):x}", str(binary)]).decode()
        assert re.search(r"^\s*[0-9a-f]+:\s+[0-9a-f ]+\s+\S", assembly, re.M)
        witnesses[side] = assembly
    assert manifest["binaries"]["base"] != manifest["binaries"]["head"]
    assert "compact_str" in witnesses["base"] or "EmitDocument" in witnesses["base"]
    assert "compact_str" not in witnesses["head"] and "EmitDocument" not in witnesses["head"]
    manifest["changedFunctionWitnessBeforeWindows"] = True

    def check_custody(phase):
        for filename in HEAD_SOURCES:
            assert not (base / filename).exists() and not (base / filename).is_symlink()
        assert command("driver-" + phase + "-head", ["git", "-C", str(driver_root), "rev-parse", "HEAD"]).decode().strip() == driver_sha
        for side, root in roots.items():
            expected = BASE if side == "base" else HEAD
            assert command(side + "-" + phase + "-head", ["git", "-C", str(root), "rev-parse", "HEAD"]).decode().strip() == expected
            assert command(side + "-" + phase + "-tree", ["git", "-C", str(root), "rev-parse", "HEAD^{tree}"]).decode().strip() == manifest[side + "Tree"]
            assert command(side + "-" + phase + "-clean", ["git", "-C", str(root), "status", "--porcelain", "--untracked-files=no"]).strip() == b""
            assert sha((out / (side + "-allocations")).read_bytes()) == manifest["binaries"][side]
            for entry in manifest["sources"]:
                if entry["side"] == side:
                    assert sha((root / entry["path"]).read_bytes()) == entry["sha256"]
            directory = root / "davinci/vize_l4/examples/tsrx_requested_map_observer"
            assert (directory / "main.rs").read_bytes() == (driver_root / "harness.rs").read_bytes()
            assert (directory / "allocations.rs").read_bytes() == allocator
        assert sha(input_file.read_bytes()) == manifest["inputSha256"]
        for name, expected in own.items():
            assert sha((driver_root / name).read_bytes()) == expected

    check_custody("before-windows")
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    packets = {}
    counters = {}
    for side in roots:
        binary = str(out / (side + "-allocations"))
        packets[side] = json.loads(command(side + "-verify", [binary, "verify", str(input_file), "false"]))
        counters[side] = json.loads(command(side + "-allocations", [binary, "allocations", str(input_file), "false"]))
    assert packets["base"] == packets["head"] and len(packets["base"]) == 36
    output_hashes = []
    for (name, source), (actual_name, code, source_map) in zip(inputs, packets["base"]):
        assert actual_name == name and isinstance(code, str) and isinstance(source_map, str)
        parsed = json.loads(source_map)
        assert (parsed["version"], parsed["file"], parsed["sources"], parsed["sourcesContent"]) == (3, name, [name], [source])
        output_hashes.append({"name": name, "codeSha256": sha(code.encode()), "mapSha256": sha(source_map.encode())})
    assert len(counters["base"]) == len(counters["head"]) == 72
    rows = []
    failures = []
    for index, (before, after) in enumerate(zip(counters["base"], counters["head"])):
        name = inputs[index % 36][0]
        phase = "cold" if index < 36 else "warm"
        validate(before, name, phase)
        validate(after, name, phase)
        delta = deltas(before, after)
        rows.append({"name": name, "phase": phase, "base": before, "head": after, "delta": delta})
        failures.extend(positive_cells(name, phase, delta))
    (out / "report.json").write_text(json.dumps({"manifest": manifest, "outputHashes": output_hashes, "rows": rows, "failures": failures}, indent=2) + "\n")
    check_custody("final")
    for side, root in roots.items():
        expected = ["davinci/vize_l4/examples/tsrx_requested_map_observer/allocations.rs", "davinci/vize_l4/examples/tsrx_requested_map_observer/main.rs"]
        assert command(side + "-final-untracked", ["git", "-C", str(root), "ls-files", "--others", "--exclude-standard"]).decode().splitlines() == expected
    manifest["finalCustodyVerified"] = True
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    (out / "report.json").write_text(json.dumps({"manifest": manifest, "outputHashes": output_hashes, "rows": rows, "failures": failures}, indent=2) + "\n")
    print(json.dumps({"wholeCodeMapPackets": 36, "allocationWindows": 72, "failures": failures}), flush=True)
    reject_growth(failures)


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    else:
        main()
