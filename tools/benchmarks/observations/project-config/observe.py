import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

def instructions(content, stderr):
    events = re.findall(r"^events: (.+)$", content, re.M)
    summaries = re.findall(r"^summary: ([0-9 ]+)$", content, re.M)
    totals = re.findall(r"^totals: ([0-9 ]+)$", content, re.M)
    collected = re.findall(r"^==[0-9]+== Collected :\s+([0-9 ]+)$", stderr, re.M)
    assert len(events) == len(summaries) == len(totals) == len(collected) == 1, "missing or duplicated instruction receipt"
    columns = events[0].split()
    header = list(map(int, summaries[0].split()))
    footer = list(map(int, totals[0].split()))
    assert columns.count("Ir") == 1 and len(columns) == len(header) == len(footer), "invalid instruction events"
    count = footer[columns.index("Ir")]
    # Program-termination headers can remain zero after instrumentation was
    # stopped. The actual footer must agree with Callgrind's independent
    # collected-event receipt; a zero/missing footer cannot qualify a window.
    assert count > 0, "empty actual instruction window"
    assert header[columns.index("Ir")] in [0, count], "header/footer instruction mismatch"
    assert count == int(collected[0].strip()), "collected/footer instruction mismatch"
    return count

def counter_controls():
    content = "events: Ir\nsummary: 0\ntotals: 21\n"
    stderr = "==42== Collected : 21\n"
    assert instructions(content, stderr) == 21
    rejected = [
        (content.replace("totals: 21\n", ""), stderr),
        (content + "totals: 21\n", stderr),
        (content.replace("summary: 0", "summary: 20"), stderr),
        (content, stderr.replace("21", "20")),
        (content.replace("totals: 21", "totals: 0"), stderr.replace("21", "0")),
        (content + "events: Ir\n", stderr),
        (content.replace("Ir", "Dr"), stderr),
        (content, ""),
    ]
    for bad_content, bad_stderr in rejected:
        try:
            instructions(bad_content, bad_stderr)
        except AssertionError:
            continue
        raise AssertionError("invalid instruction receipt was admitted")
    print("eight empty/missing/duplicate/inconsistent instruction receipt controls passed")

if sys.argv[1:] == ["--self-test"]:
    counter_controls()
    sys.exit(0)
if sys.argv[1:2] == ["--check-callgrind"]:
    print(instructions(Path(sys.argv[2]).read_text(), Path(sys.argv[3]).read_text()))
    sys.exit(0)

SOURCE = Path(sys.argv[1]).resolve()
OUT = Path(sys.argv[2]).resolve()
BASE, HEAD = sys.argv[3:5]
DRIVER = Path(__file__).parent.resolve()
OUT.mkdir(parents=True, exist_ok=True)
assert re.fullmatch(r"[0-9a-f]{40}", BASE)
assert re.fullmatch(r"[0-9a-f]{40}", HEAD)
driver_sha = subprocess.check_output(["git", "-C", str(DRIVER), "rev-parse", "HEAD"]).decode().strip()
assert driver_sha == os.environ["GITHUB_WORKFLOW_SHA"]

def command(name, args, cwd=None):
    result = subprocess.run(args, cwd=cwd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    (OUT / f"{name}.stdout").write_bytes(result.stdout)
    (OUT / f"{name}.stderr").write_bytes(result.stderr)
    (OUT / f"{name}.status.json").write_text(json.dumps({"argv": args, "status": result.returncode}) + "\n")
    if result.returncode != 0:
        raise RuntimeError(f"{name} failed: {result.stderr.decode(errors='replace')}")
    return result.stdout

def git(*args):
    return subprocess.check_output(["git", "-C", str(SOURCE), *args])

command("base-fetch", ["git", "-C", str(SOURCE), "fetch", "--depth=1", "origin", BASE])
assert git("rev-parse", "HEAD").decode().strip() == HEAD
allowed = {
    "davinci/vize_l0/src/config.rs",
    "davinci/vize_l0/src/config/discovery.rs",
    "davinci/vize_l0/src/config/discovery/tests.rs",
    "crates/vize/src/commands/check/runner/resolve/config.rs",
    "crates/vize_maestro/src/ide/tsconfig_paths.rs",
}
assert set(git("diff", "--name-only", BASE, HEAD).decode().splitlines()) == allowed
compiler_path = "crates/vize_atelier_sfc/src/script/context/external_types/resolution/project.rs"
assert git("show", f"{BASE}:{compiler_path}") == git("show", f"{HEAD}:{compiler_path}")
captured = allowed | {compiler_path}
(OUT / "candidate.patch").write_bytes(git("diff", "--binary", BASE, HEAD))
manifest = {"base": BASE, "head": HEAD, "driver": driver_sha, "eventHead": os.environ.get("GITHUB_SHA"), "scope": "exact CLI discovery source modules; other consumers require complete product Check", "sources": [], "driverSources": [], "stage": []}
for path in [Path(__file__), DRIVER / "harness.rs"]:
    data = path.read_bytes()
    relative = path.relative_to(DRIVER)
    original = subprocess.check_output(["git", "-C", str(DRIVER), "show", f"{driver_sha}:tools/benchmarks/observations/project-config/{relative}"])
    assert data == original, f"driver source changed: {relative}"
    manifest["driverSources"].append({"path": str(relative), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
for side, sha in [("old", BASE), ("new", HEAD)]:
    for name in sorted(captured):
        exists = subprocess.run(["git", "-C", str(SOURCE), "cat-file", "-e", f"{sha}:{name}"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0
        if not exists:
            continue
        data = git("show", f"{sha}:{name}")
        target = OUT / "sources" / side / name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(data)
        manifest["sources"].append({"side": side, "path": name, "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
for name, args in [
    ("rustc", ["rustc", "-Vv"]),
    ("valgrind", ["valgrind", "--version"]),
    ("uname", ["uname", "-a"]),
    ("packages", ["dpkg-query", "-W", "valgrind", "strace", "libc6", "gcc"]),
]:
    command(name, args)
assert (OUT / "valgrind.stdout").read_text().strip() == "valgrind-3.22.0"
assert re.search(r"^release: 1\.100\.0$", (OUT / "rustc.stdout").read_text(), re.M)
assert re.search(r"^host: x86_64-unknown-linux-gnu$", (OUT / "rustc.stdout").read_text(), re.M)
(OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")

stage = OUT / "stage"
stage.mkdir()
helper = OUT / "sources/new/davinci/vize_l0/src/config/discovery.rs"
(stage / "config").mkdir()
shutil.copy2(helper, stage / "config/discovery.rs")
(stage / "config.rs").write_text("pub mod discovery;\n")
(stage / "vize_l0.rs").write_text("pub mod config;\n")
parts = ["#![allow(dead_code)]\nuse std::path::{Path,PathBuf};\n"]
for side in ["old", "new"]:
    path = OUT / f"sources/{side}/crates/vize/src/commands/check/runner/resolve/config.rs"
    parts.append(f'mod {side} {{\nuse super::*;\npub mod nested {{\n#[path="{path}"] pub mod config;\n}}\n')
    for kind, args, call in [
        ("nearest", "path:&Path", "find_nearest_tsconfig_path(path)"),
        ("within", "path:&Path,boundary:&Path", "find_nearest_tsconfig_path_within(path,boundary)"),
        ("directory", "path:&Path", "project_config_path(path)"),
    ]:
        parts.append(f'#[unsafe(no_mangle)] #[inline(never)] pub fn {side}_{kind}({args})->Option<PathBuf>{{nested::config::{call}}}\n')
    parts.append("}\n")
parts.append((DRIVER / "harness.rs").read_text())
# The wrapper import and the harness import share Path/PathBuf intentionally;
# keep one declaration while both complete owning source modules stay untouched.
parts[0] = "#![allow(dead_code)]\n"
(stage / "comparison.rs").write_text("".join(parts))
(stage / "profile.c").write_text('#include <valgrind/callgrind.h>\nvoid profile_start(void){CALLGRIND_START_INSTRUMENTATION;CALLGRIND_ZERO_STATS;}\nvoid profile_stop(void){CALLGRIND_STOP_INSTRUMENTATION;}\n')
command("profile-c", ["gcc", "-O3", "-c", str(stage / "profile.c"), "-o", str(stage / "profile.o")])
common = ["--edition=2024", "-C", "opt-level=3", "-C", "panic=abort"]
command("helper-build", ["rustc", *common, "--crate-name", "vize_l0", "--crate-type", "rlib", str(stage / "vize_l0.rs"), "-o", str(stage / "libvize_l0.rlib")])
test_source = OUT / "sources/new/davinci/vize_l0/src/config/discovery/tests.rs"
(stage / "config/discovery").mkdir()
shutil.copy2(test_source, stage / "config/discovery/tests.rs")
(stage / "test.rs").write_text("mod config;\n")
command("host-controls-build", ["rustc", "--edition=2024", "--test", str(stage / "test.rs"), "-o", str(stage / "host-controls")])
controls = command("host-controls", [str(stage / "host-controls")])
assert b"test result: ok. 4 passed; 0 failed; 0 ignored" in controls
binary = stage / "compare"
command("binary-build", ["rustc", *common, "--extern", f"vize_l0={stage / 'libvize_l0.rlib'}", "-C", f"link-arg={stage / 'profile.o'}", "--emit=link,asm,llvm-ir", str(stage / "comparison.rs"), "-o", str(binary)])
command("binary-size", ["size", str(binary)])
command("binary-symbols", ["nm", "-S", "--size-sort", str(binary)])
command("binary-disassembly", ["objdump", "-drwC", str(binary)])
(OUT / "binary.sha256").write_text(hashlib.sha256(binary.read_bytes()).hexdigest() + "\n")
for path in sorted(stage.rglob("*")):
    if path.is_file() and path.suffix in [".rs", ".c"]:
        data = path.read_bytes()
        manifest["stage"].append({"path": str(path.relative_to(stage)), "sha256": hashlib.sha256(data).hexdigest(), "bytes": len(data)})
(OUT / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
fixture = OUT / "fixture"
expected_cases = []
for family, filename, direct in [("typescript", "tsconfig.json", True), ("javascript", "jsconfig.json", True), ("ancestor1", "tsconfig.json", False), ("ancestor8", "tsconfig.json", False), ("ancestor32", "tsconfig.json", False)]:
    expected_cases.extend([(family, str(fixture / family / filename)), (family + "-within", str(fixture / family / filename))])
    if direct:
        expected_cases.append((family + "-directory", str(fixture / family / filename)))
expected_cases.extend([("absent-within", None), ("outside-boundary", None), ("config-directory", str(fixture / "config-directory/tsconfig.json"))])
assert len(expected_cases) == 15
summary = []
failures = []
for case in range(15):
    sides = {}
    for side in ["old", "new"]:
        stem = f"case-{case:02}-{side}"
        callgrind = OUT / f"{stem}.callgrind"
        output = command(stem, ["valgrind", "--tool=callgrind", "--instr-atstart=no", f"--callgrind-out-file={callgrind}", str(binary), side, str(case), str(fixture)])
        row = json.loads(output)
        assert (row["case"], row["selected"]) == expected_cases[case]
        row["instructions"] = instructions(callgrind.read_text(), (OUT / f"{stem}.stderr").read_text())
        trace = OUT / f"{stem}.strace"
        observed = command(stem + "-trace", ["strace", "-s", "4096", "-e", "trace=%file,write", "-o", str(trace), str(binary), side, str(case), str(fixture)])
        assert json.loads(observed) == {key: value for key, value in row.items() if key != "instructions"}
        lines = trace.read_text().splitlines()
        begin = next(i for i, line in enumerate(lines) if 'write(2, "QUERY-BEGIN' in line)
        end = next(i for i, line in enumerate(lines) if 'write(2, "QUERY-END' in line)
        row["probes"] = []
        for line in lines[begin + 1:end]:
            if str(fixture) not in line:
                continue
            # Failed stat calls display a process-specific output-buffer
            # address. Retain the raw trace, and compare the actual syscall,
            # full strace-encoded pathname and kernel result independently.
            path = re.search(r'"((?:\\.|[^"\\])*)"', line)
            result = re.search(r"\)\s+=\s+(.+)$", line)
            assert path and result, f"unparsed file probe: {line}"
            row["probes"].append({"syscall": line.split("(", 1)[0], "path": path.group(1), "result": result.group(1)})
        assert row["probes"], "missing actual file probes"
        sides[side] = row
    old, new = sides["old"], sides["new"]
    for key in ["case", "queries", "calls", "bytes", "selected", "probes"]:
        if old[key] != new[key]:
            failures.append({"case": case, "field": key})
    if new["instructions"] > old["instructions"]:
        failures.append({"case": case, "field": "instructions", "old": old["instructions"], "new": new["instructions"]})
    summary.append(sides)
    (OUT / "summary.json").write_text(json.dumps({"cases": summary, "failures": failures}, indent=2) + "\n")
assert git("status", "--porcelain").strip() == b"", "source checkout changed"
assert not failures, json.dumps(failures)
