"""Instruction windows over the exact ordinary binaries of Rspack run 47434043506.

No compiler build or new latency observation occurs. Callgrind toggles collection
at the exact public compile symbol and dumps each complete invocation. The warm
mode retains all150 warmup calls and all240 timed-work calls separately. The
observer's own nanoseconds under instrumentation are discarded as timing data.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import zipfile

REPO = "ubugeeei-prod/vize"
BASE = "70d043ca33307ce285157ed39a3f9ddc9bd62e4f"
HEAD = "b43797330e8b68e5be88a629babb06e00194e6fa"
ARTIFACT = 15896002780
ARCHIVE_HASH = "b739456b03816b8314435ad3d4795010ed3e586aa85cf4cce985160803138ad4"
RUN = 47434043506
OBSERVER = "tools/benchmarks/scripts/tsrx-no-map-observer.rs.txt"
ALLOCATOR = "tools/benchmarks/scripts/content-mapper-normalize-alloc.rs.txt"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def instruction_count(content, symbol=None, require_positive=True):
    events = re.findall(r"^events: (.+)$", content, re.M)
    summaries = re.findall(r"^summary: ([0-9 ]+)$", content, re.M)
    totals = re.findall(r"^totals: ([0-9 ]+)$", content, re.M)
    positions = re.findall(r"^positions: (.+)$", content, re.M)
    assert len(events) == len(summaries) == len(totals) == len(positions) == 1
    columns = events[0].split()
    values = list(map(int, summaries[0].split()))
    footer = list(map(int, totals[0].split()))
    assert len(columns) == len(values) == len(footer) and columns == ["Ir"]
    count = values[0]
    assert count == footer[0], "compile-return header/footer counters differ"
    exclusive = 0
    association = False
    position_columns = len(positions[0].split())
    for line in content.splitlines():
        if line.startswith("calls="):
            association = True
            continue
        if line and line[0] in "*+-0123456789":
            costs = line.split()[position_columns:]
            if association:
                association = False
                continue
            if costs:
                exclusive += int(costs[0])
    assert exclusive == count, "exclusive instruction rows differ from actual totals"
    if require_positive:
        assert count > 0, "empty actual instruction window"
    if symbol is not None:
        assert any(line.startswith("desc:") and "after" in line and symbol in line
                   for line in content.splitlines()), "window lacks exact compile-return trigger"
    return count


def self_test():
    good = ("positions: line\nevents: Ir\nsummary: 21\n"
            "desc: Trigger: after call to original_compile\n"
            "fn=original_compile\n1 12\ncfn=helper\ncalls=1 1\n1 9\n"
            "fn=helper\n1 9\ntotals: 21\n")
    assert instruction_count(good, "original_compile") == 21
    invalid_rows = [good.replace("21", "0").replace("1 12", "1 0").replace("1 9", "1 0"),
                    good.replace("Ir", "Dr"), good.replace("original_compile", "unrelated"),
                    good + "summary: 2\n", good.replace("totals: 21", "totals: 22"),
                    good.replace("1 12", "1 11")]
    for invalid in invalid_rows:
        try:
            instruction_count(invalid, "original_compile")
        except AssertionError:
            continue
        raise AssertionError("accepted an empty, missing, duplicate, foreign or inconsistent window")
    print("six empty/missing/foreign/duplicate/footer/exclusive-row controls passed")


def main():
    source, out = map(lambda value: Path(value).resolve(), sys.argv[1:3])
    driver = Path(__file__).resolve()
    out.mkdir(parents=True, exist_ok=False)
    raw = out / "raw"
    raw.mkdir()

    def command(label, args, timeout=240):
        try:
            result = subprocess.run(args, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                    timeout=timeout)
        except subprocess.TimeoutExpired as error:
            (raw / f"{label}.stdout").write_bytes(error.stdout or b"")
            (raw / f"{label}.stderr").write_bytes(error.stderr or b"")
            (raw / f"{label}.status.json").write_text(json.dumps({"argv": args, "timeout": timeout}))
            raise
        (raw / f"{label}.stdout").write_bytes(result.stdout)
        (raw / f"{label}.stderr").write_bytes(result.stderr)
        (raw / f"{label}.status.json").write_text(json.dumps({"argv": args, "returncode": result.returncode}))
        assert result.returncode == 0, f"child failed: {label}: {result.stderr.decode(errors='replace')}"
        return result.stdout

    driver_sha = command("driver-head", ["git", "-C", str(driver.parent), "rev-parse", "HEAD"]).decode().strip()
    assert driver_sha == os.environ["GITHUB_WORKFLOW_SHA"]
    committed = command("driver-source", ["git", "-C", str(driver.parent), "show", f"{driver_sha}:tools/benchmarks/observations/tsrx-no-map-instructions/observe.py"])
    assert committed == driver.read_bytes()
    assert command("source-head", ["git", "-C", str(source), "rev-parse", "HEAD"]).decode().strip() == HEAD
    assert command("valgrind-version", ["valgrind", "--version"]).decode().strip() == "valgrind-3.22.0"
    command("host", ["uname", "-a"])
    command("packages", ["dpkg-query", "-W", "valgrind", "binutils", "libc6"])
    metadata = json.loads(command("artifact-metadata", ["gh", "api", f"repos/{REPO}/actions/artifacts/{ARTIFACT}"]))
    assert metadata["id"] == ARTIFACT and not metadata["expired"]
    assert metadata["workflow_run"]["id"] == RUN
    assert metadata["workflow_run"]["head_sha"] == HEAD
    assert metadata["digest"] == "sha256:" + ARCHIVE_HASH
    archive = command("artifact-download", ["gh", "api", f"repos/{REPO}/actions/artifacts/{ARTIFACT}/zip"])
    assert sha(archive) == ARCHIVE_HASH, "archive differs from GitHub's exact artifact digest"
    archive_path = out / "artifact.zip"
    archive_path.write_bytes(archive)
    preserved = out / "preserved"
    preserved.mkdir()
    with zipfile.ZipFile(archive_path) as bundle:
        for info in bundle.infolist():
            path = Path(info.filename)
            assert not path.is_absolute() and ".." not in path.parts
            assert (info.external_attr >> 16) & 0o170000 != 0o120000
        bundle.extractall(preserved)
    report = json.loads((preserved / "report.json").read_text())
    assert (report["baseSha"], report["headSha"]) == (BASE, HEAD)
    assert report["profile"] == "ci-opt" and report["features"] == ["typescript"]
    assert re.search(r"^release: 1\.100\.0$", report["toolchain"], re.M)
    assert sha((preserved / "inputs.json").read_bytes()) == report["inputSha256"]
    for filename, field in [(OBSERVER, "observerSha256"), (ALLOCATOR, "allocatorSha256")]:
        original = command("source-" + field, ["git", "-C", str(source), "show", f"{HEAD}:{filename}"])
        assert sha(original) == report[field]
    inputs = json.loads((preserved / "inputs.json").read_text())
    assert len(inputs) == 30 and len({name for name, _ in inputs}) == 30
    for index, (name, text) in enumerate(inputs):
        original = command(f"input-{index:02}", ["git", "-C", str(source), "show", f"{HEAD}:tests/_fixtures/tsrx/{name}"])
        assert original == text.encode(), name
    symbols = {}
    for side in ["base", "head"]:
        binary = preserved / f"{side}-latency"
        assert sha(binary.read_bytes()) == report["artifactHashes"][binary.name]
        assert binary.stat().st_size == report["observerArtifactBytes"][side]
        assert binary.read_bytes().startswith(b"\x7fELF")
        binary.chmod(0o755)
        named = command(f"{side}-symbols-named", ["nm", "--defined-only", "--print-size", "--numeric-sort", "--demangle", str(binary)]).decode().splitlines()
        original = command(f"{side}-symbols-original", ["nm", "--defined-only", "--print-size", "--numeric-sort", str(binary)]).decode().splitlines()
        found = [line for line in named if line.endswith(" vize_l4::lang::tsrx::compile")]
        assert len(found) == 1, "ambiguous public compilation boundary"
        address, size, kind, _ = found[0].split(maxsplit=3)
        raw_symbol = [line.split(maxsplit=3)[3] for line in original if line.split()[:3] == [address, size, kind]]
        assert len(raw_symbol) == 1 and int(size, 16) > 0
        symbols[side] = raw_symbol[0]
    manifest = {"schema": 1, "driver": driver_sha, "driverSha256": sha(committed),
                "sourceBase": BASE, "sourceHead": HEAD, "originalRun": RUN,
                "originalArtifact": ARTIFACT, "archiveSha256": ARCHIVE_HASH,
                "binarySha256": report["artifactHashes"], "symbols": symbols,
                "timingObservation": False, "binaryRebuild": False,
                "scope": "exact public whole-compile Ir windows, including callees; no RSS or shipping-size claim"}
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    observations = []
    failures = []
    for erased in [False, True]:
        variant = report["erasure"] if erased else report
        assert variant["options"] == {"target": "dom", "sourceMap": False, "eraseTypes": erased}
        assert len(variant["outputHashes"]) == 30
        assert not variant["allocations"]["regressed"]
        assert len(variant["allocations"]["rows"]) == 60
        assert all(row["base"] == row["head"] for row in variant["allocations"]["rows"])
        expected_outputs = json.loads((preserved / "raw" / ("erasure-verify-base.stdout" if erased else "verify-base.stdout")).read_text())
        assert [name for name, _ in expected_outputs] == [name for name, _ in inputs]
        assert [{"name": name, "sha256": sha(code.encode())} for name, code in expected_outputs] == variant["outputHashes"]
        for side in ["base", "head"]:
            actual = command(f"verify-{erased}-{side}", [str(preserved / f"{side}-latency"), "verify", str(preserved / "inputs.json"), str(erased).lower()])
            assert json.loads(actual) == expected_outputs, "every output byte must match original verified results"
        for mode in ["cold", "warm"]:
            calls, warmups, iterations = (30, 0, 1) if mode == "cold" else (390, 150, 8)
            for repeat in range(3):
                sides = {}
                for side in ["base", "head"]:
                    label = f"erased-{erased}-{mode}-{repeat}-{side}"
                    prefix = raw / f"{label}.callgrind"
                    args = ["valgrind", "--tool=callgrind", "--error-exitcode=97", "--demangle=no",
                            "--collect-atstart=no", f"--toggle-collect={symbols[side]}",
                            f"--zero-before={symbols[side]}", f"--dump-after={symbols[side]}",
                            f"--callgrind-out-file={prefix}", str(preserved / f"{side}-latency"),
                            mode, str(preserved / "inputs.json"), str(erased).lower()]
                    result = json.loads(command(label, args))
                    assert (result["mode"], result["eraseTypes"], result["modules"], result["iterations"], result["bytes"]) == (mode, erased, 30, iterations, variant["codeBytes"] * iterations)
                    windows = sorted(prefix.parent.glob(prefix.name + ".*"), key=lambda path: int(path.name.rsplit(".", 1)[1]))
                    assert len(windows) == calls, "incomplete actual public compile invocation coverage"
                    assert [int(path.name.rsplit(".", 1)[1]) for path in windows] == list(range(1, calls + 1))
                    counts = [instruction_count(path.read_text(), symbols[side]) for path in windows]
                    assert instruction_count(prefix.read_text(), require_positive=False) == 0, "events escaped complete compilation windows"
                    measured = counts[warmups:]
                    per_module = [sum(measured[index::30]) for index in range(30)]
                    sides[side] = {"allCompileInstructions": counts, "warmupCalls": warmups,
                                   "measuredCalls": len(measured), "perModuleInstructions": per_module,
                                   "warmupModuleInstructions": [sum(counts[:warmups][index::30]) for index in range(30)],
                                   "instructionsPerCorpus": sum(measured) / iterations}
                row = {"eraseTypes": erased, "mode": mode, "repeat": repeat, "sides": sides}
                phases = ["perModuleInstructions"]
                if mode == "warm":
                    phases.append("warmupModuleInstructions")
                for phase in phases:
                    for index, (before, after) in enumerate(zip(sides["base"][phase], sides["head"][phase])):
                        if after > before:
                            failures.append({"eraseTypes": erased, "mode": mode, "repeat": repeat,
                                             "phase": phase, "input": inputs[index][0],
                                             "base": before, "head": after})
                observations.append(row)
                (out / "report.json").write_text(json.dumps({"manifest": manifest, "observations": observations, "failures": failures}, indent=2) + "\n")
                print(json.dumps({"eraseTypes": erased, "mode": mode, "repeat": repeat,
                                  "baseIr": sides["base"]["instructionsPerCorpus"],
                                  "headIr": sides["head"]["instructionsPerCorpus"]}), flush=True)
    for filename, expected in report["artifactHashes"].items():
        assert sha((preserved / filename).read_bytes()) == expected, "preserved binary changed"
    assert sha((preserved / "inputs.json").read_bytes()) == report["inputSha256"]
    assert command("final-source-state", ["git", "-C", str(source), "status", "--porcelain"]).strip() == b""
    assert driver.read_bytes() == committed
    assert not failures, f"preserved source binaries have {len(failures)} instruction regressions; every window retained"


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    else:
        main()
