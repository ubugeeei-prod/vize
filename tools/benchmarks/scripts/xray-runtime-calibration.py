"""Qualify actual XRay entry/exit records before instrumenting product binaries."""

import collections
import hashlib
import json
import os
from pathlib import Path
import platform
import resource
import subprocess
import time

import yaml


ROOT = Path(__file__).resolve().parents[3]
OUT = Path(os.environ["RUNNER_TEMP"]) / "xray-runtime-calibration"
OUT.mkdir(exist_ok=False)
SOURCE = ROOT / "tools/benchmarks/observers/xray-calibration.rs"


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def run(label, argv, env=None):
    started = time.monotonic_ns()
    before = resource.getrusage(resource.RUSAGE_CHILDREN)
    result = subprocess.run(argv, capture_output=True, env=env, timeout=120)
    after = resource.getrusage(resource.RUSAGE_CHILDREN)
    (OUT / (label + ".stdout")).write_bytes(result.stdout)
    (OUT / (label + ".stderr")).write_bytes(result.stderr)
    receipt = {
        "argv": [str(x) for x in argv],
        "status": result.returncode,
        "wallNs": time.monotonic_ns() - started,
        "userSeconds": after.ru_utime - before.ru_utime,
        "systemSeconds": after.ru_stime - before.ru_stime,
        "minorFaults": after.ru_minflt - before.ru_minflt,
        "majorFaults": after.ru_majflt - before.ru_majflt,
        "voluntaryContextSwitches": after.ru_nvcsw - before.ru_nvcsw,
        "involuntaryContextSwitches": after.ru_nivcsw - before.ru_nivcsw,
    }
    (OUT / (label + ".process.json")).write_text(json.dumps(receipt, indent=2))
    assert result.returncode == 0, (label, result.stderr.decode(errors="replace"))
    return result.stdout, receipt


identity = {"sourceSha": run("source", ["git", "rev-parse", "HEAD"])[0].decode().strip()}
assert run("source-clean", ["git", "status", "--porcelain"])[0] == b""
identity.update(
    sourceFileSha256=sha(SOURCE),
    driverSha256=sha(Path(__file__)),
    kernel=platform.platform(),
    rustc=run("rustc", ["rustc", "-Vv"])[0].decode(),
    clang=run("clang", ["clang-18", "--version"])[0].decode(),
    xrayTool=run("xray-version", ["llvm-xray-18", "--version"])[0].decode(),
    packages=run("runtime-packages", ["dpkg-query", "-W", "clang-18", "llvm-18", "libclang-rt-18-dev", "lld-18", "python3-yaml"])[0].decode(),
    cpuInfo=run("cpu", ["lscpu", "--json"])[0].decode(),
)
(OUT / "identity.json").write_text(json.dumps(identity, indent=2))
common = ["rustc", "--edition=2024", "-Copt-level=2", "-Cdebuginfo=1", str(SOURCE)]
plain = OUT / "plain"
traced = OUT / "instrumented"
run("build-plain", [*common, "-o", str(plain)])
build_env = dict(os.environ, RUSTC_BOOTSTRAP="1")
run("build-instrumented", [
    *common, "-Zinstrument-xray=always", "-Clinker=clang-18",
    "-Clink-arg=-fxray-instrument", "-Clink-arg=-fuse-ld=lld-18",
    "-o", str(traced),
], build_env)
run("instrumentation-map", ["llvm-xray-18", "extract", "--symbolize", str(traced)])
rows = []
expected = b'{"expectedCallsPerFunction":10000,"checksum":1550105000}\n'
names = ["xray_census_leaf", "xray_census_parent"]
for round_index, order in enumerate([
    ["plain", "disabled", "enabled"],
    ["enabled", "disabled", "plain"],
    ["disabled", "plain", "enabled"],
]):
    for mode in order:
        label = f"r{round_index}-{mode}"
        directory = OUT / label
        directory.mkdir()
        env = dict(os.environ)
        for key in list(env):
            if key.startswith("XRAY_"):
                del env[key]
        if mode != "plain":
            env["XRAY_OPTIONS"] = (
                f"patch_premain={'true' if mode == 'enabled' else 'false'} "
                f"xray_mode=xray-basic xray_logfile_base={directory}/trace."
            )
            env["XRAY_BASIC_OPTIONS"] = "func_duration_threshold_us=0"
        stdout, usage = run(label, [str(plain if mode == "plain" else traced)], env)
        assert stdout == expected, (mode, stdout)
        counts = {name: collections.Counter() for name in names}
        headers = []
        trace_files = sorted(directory.glob("trace.*"))
        for index, trace_file in enumerate(trace_files):
            # LLVM 18 infers the wrong byte order for a header without records.
            # Only the inactive control may have exactly this 32-byte v3 header.
            if trace_file.stat().st_size == 32:
                header = trace_file.read_bytes()
                assert mode == "disabled" and header[:4] == b"\x03\x00\x00\x00"
                headers.append({"headerOnly": True, "version": 3, "type": 0, "rawHex": header.hex()})
                continue
            converted, _ = run(label + f"-convert-{index}", [
                "llvm-xray-18", "convert", "-f", "yaml", "--symbolize",
                "--instr_map=" + str(traced), str(trace_file),
            ])
            packet = yaml.safe_load(converted)
            headers.append(packet["header"])
            for event in packet.get("records") or []:
                if event.get("function") in counts:
                    counts[event["function"]][event["kind"]] += 1
        for name in names:
            wanted = {"function-enter": 10000, "function-exit": 10000} if mode == "enabled" else {}
            assert dict(counts[name]) == wanted, (label, name, counts[name], wanted)
        rows.append({
            "round": round_index, "mode": mode, "process": usage,
            "counts": {name: dict(count) for name, count in counts.items()},
            "headers": headers,
            "traceFiles": [{"name": str(p.relative_to(OUT)), "sha256": sha(p), "bytes": p.stat().st_size} for p in trace_files],
        })
        (OUT / "progress.json").write_text(json.dumps(rows, indent=2))
report = {
    "identity": identity, "plainImageSha256": sha(plain), "instrumentedImageSha256": sha(traced),
    "records": rows, "conclusion": "known 10000 entry/exit counts match in all three enabled runs; controls preserve output and have no traced canary calls",
    "scope": "Blacksmith runtime calibration only. No product function coverage or speedup claim. Prebuilt Rust stdlib and libc are not instrumented. Timing includes process startup; raw rusage is retained, not a product performance ranking. LLVM trace cycle-frequency metadata is unqualified as a physical PMU measurement.",
}
(OUT / "receipt.json").write_text(json.dumps(report, indent=2))
print(json.dumps({"conclusion": report["conclusion"], "receipt": str(OUT / "receipt.json")}))
