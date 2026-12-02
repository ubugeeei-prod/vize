import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import statistics
import subprocess

root = Path.cwd()
evidence = root / "tsrx-empty-evidence"
evidence.mkdir()
base_sha = os.environ["BASE_SHA"]
head_sha = os.environ["HEAD_SHA"]
driver = root / "tools/benchmarks/scripts/tsrx-empty-profile.rs"
profile = os.environ["BENCH_PROFILE"]
profile_description = {
    "ci-opt": "ci-opt (opt-level=3, thin LTO, 16 codegen units)",
    "release": "shipped release (opt-level=3, fat LTO, one codegen unit)",
}[profile]


def run(args, **kwargs):
    return subprocess.run(args, check=True, text=True, capture_output=True, **kwargs).stdout


def sha256(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def write_json(name, data):
    (evidence / name).write_text(json.dumps(data, indent=2) + "\n")


binaries = {}
for label, source_sha in [("base", base_sha), ("head", head_sha)]:
    source = root / label
    assert run(["git", "rev-parse", "HEAD"], cwd=source).strip() == source_sha
    example = source / "davinci/vize_l4/examples/tsrx_empty_profile.rs"
    example.parent.mkdir(exist_ok=True)
    shutil.copyfile(driver, example)
    env = {**os.environ, "CARGO_TARGET_DIR": str(root / "targets" / label)}
    with (evidence / f"build-{label}.jsonl").open("w") as stdout:
        with (evidence / f"build-{label}.stderr").open("w") as stderr:
            subprocess.run(
                ["cargo", "build", "--locked", "-p", "vize_l4", "--profile", profile,
                 "--features", "typescript", "--example", "tsrx_empty_profile", "--message-format=json"],
                cwd=source, env=env, check=True, stdout=stdout, stderr=stderr,
            )
    records = [json.loads(line) for line in (evidence / f"build-{label}.jsonl").read_text().splitlines()]
    executable = [record["executable"] for record in records
                  if record.get("reason") == "compiler-artifact" and record.get("executable")
                  and record["target"]["name"] == "tsrx_empty_profile"]
    assert len(executable) == 1
    binary = evidence / f"profile-{label}"
    shutil.copy2(executable[0], binary)
    binaries[label] = binary

# Flush both observer images before memory sampling: copied executable pages
# must not be transiently accounted as private dirty file-backed memory.
os.sync()
corpus = root / "base/tests/_fixtures/tsrx/mount"
inputs = [{"name": file.name, "sha256": sha256(file), "bytes": file.stat().st_size}
          for file in sorted(corpus.glob("*.tsrx"))]
assert len(inputs) == 18, len(inputs)
write_json("inputs.json", inputs)
packets = {}
for label, binary in binaries.items():
    packets[label] = json.loads(run([str(binary), "packet", str(corpus), "all"]))
    write_json(f"packet-{label}.json", packets[label])
assert packets["base"] == packets["head"], "existing complete output packets changed"
control = corpus.parent / "syntax-empty-container.tsrx"
control_source = control.read_text()
assert control_source.count("A()") == 1
unused_source = control_source.replace("A()", "A(props)", 1)
(evidence / "control-unused-props.tsrx").write_text(unused_source)
write_json("control-inputs.json", [
    {"name": str(control.relative_to(root)), "sha256": sha256(control)},
    {"name": "control-unused-props.tsrx", "source_origin": str(control.relative_to(root)),
     "source_origin_sha256": sha256(control), "edit": "replace the single A() with A(props)",
     "sha256": sha256(evidence / "control-unused-props.tsrx")},
])
for lane in ["no-props", "unused-props"]:
    control_packets = {}
    for label, binary in binaries.items():
        control_packets[label] = json.loads(run([str(binary), "packet", str(corpus), lane]))
        write_json(f"packet-{lane}-{label}.json", control_packets[label])
    assert control_packets["base"] == control_packets["head"], f"{lane} complete output changed"


lanes = {}
for lane, iterations in [("all", 10000), ("empty", 200000), ("no-props", 500000),
                         ("unused-props", 500000), ("all-aa", 10000), ("empty-aa", 200000),
                         ("no-props-aa", 500000), ("unused-props-aa", 500000)]:
    samples = []
    for pair in range(9):
        observed = {}
        order = ["base", "head"] if pair % 2 == 0 else ["head", "base"]
        for label in order:
            rss_file = evidence / f"rss-{lane}-{pair}-{label}.txt"
            result = json.loads(run([
                "/usr/bin/time", "-f", "%M", "-o", str(rss_file),
                "taskset", "-c", str(min(os.sched_getaffinity(0))),
                str(binaries["base" if lane.endswith("-aa") else label]), "measure", str(corpus),
                lane.removesuffix("-aa"), str(iterations),
            ]))
            result["maxrss_kib"] = int(rss_file.read_text().strip())
            observed[label] = result
        assert observed["base"]["emitted_bytes"] == observed["head"]["emitted_bytes"]
        samples.append({"order": order, **observed,
                        "ratio": observed["head"]["elapsed_ns"] / observed["base"]["elapsed_ns"]})
    ratios = [sample["ratio"] for sample in samples]
    lanes[lane] = {"pairs": samples, "median_paired_ratio": statistics.median(ratios),
                   "base_median_ns": statistics.median(sample["base"]["elapsed_ns"] for sample in samples),
                   "head_median_ns": statistics.median(sample["head"]["elapsed_ns"] for sample in samples)}

instructions = {}
for lane, iterations in [("all", 500), ("empty", 5000), ("no-props", 5000), ("unused-props", 5000),
                         ("all-aa", 500), ("empty-aa", 5000), ("no-props-aa", 5000), ("unused-props-aa", 5000)]:
    pairs = []
    probe_lane = lane.removesuffix("-aa")
    for pair in range(3):
        observed = {}
        order = ["base", "head"] if pair % 2 == 0 else ["head", "base"]
        for label in order:
            binary = binaries["base" if lane.endswith("-aa") else label]
            counts = evidence / f"callgrind-{lane}-{pair}-{label}.out"
            run(["valgrind", "--tool=callgrind", "--quiet", f"--callgrind-out-file={counts}",
                 str(binary), "measure", str(corpus), probe_lane, str(iterations)])
            totals = [int(line.split()[1]) for line in counts.read_text().splitlines()
                      if line.startswith("summary:")]
            assert len(totals) == 1
            observed[label] = totals[0]
        pairs.append({"order": order, **observed, "ratio": observed["head"] / observed["base"]})
    instructions[lane] = {"pairs": pairs,
                          "base": statistics.median(p["base"] for p in pairs),
                          "head": statistics.median(p["head"] for p in pairs),
                          "median_paired_ratio": statistics.median(p["ratio"] for p in pairs)}

report = {"base_sha": base_sha, "head_sha": head_sha,
          "driver_sha": os.environ["DRIVER_SHA"], "driver_rs_sha256": sha256(driver),
          "profile": profile_description,
          "platform": platform.platform(), "rustc": run(["rustc", "--version"]).strip(),
          "binaries": {label: sha256(binary) for label, binary in binaries.items()},
          "same_existing_output_packets": True, "corpus_module_count": len(inputs), "lanes": lanes,
          "whole_process_instructions": instructions, "valgrind": run(["valgrind", "--version"]).strip(),
          "measurement_cpu": min(os.sched_getaffinity(0))}
write_json("report.json", report)
summary = [f"Base: `{base_sha}`; head: `{head_sha}`; driver: `{report['driver_sha']}`.",
           "", report["profile"], "", "Existing outputs: 18/18 complete packets byte-identical.", "",
           "| Workload | Base median (ms) | Head median (ms) | Median paired H/B |",
           "| --- | ---: | ---: | ---: |"]
for lane, observed in lanes.items():
    summary.append(f"| {lane} | {observed['base_median_ns'] / 1e6:.3f} | "
                   f"{observed['head_median_ns'] / 1e6:.3f} | {observed['median_paired_ratio']:.4f} |")
summary.extend(["", "Nine alternating process pairs per workload; 100 warmup iterations per process.",
                "The all lane repeats 18 existing TSRX modules 10,000 times; empty repeats the existing @empty module 200,000 times.",
                "The no-props lane repeats the existing syntax-empty-container.tsrx 500,000 times, guarding cache-miss components.",
                "The unused-props lane applies the recorded single A() to A(props) edit to that same fixture, guarding an empty admitted analysis.",
                "Every -aa lane compares the baseline executable against itself on the corresponding workload as a noise control.",
                "Native resident and dirty memory are read from smaps_rollup after the timed region; maxrss is also retained.",
                "Newly admitted inputs have no successful baseline output and are qualified by exact mounted parity separately."])
summary.extend(["", "Whole-process Callgrind instructions (three alternating pairs per lane, warmup/IO/startup included):"])
for lane, observed in instructions.items():
    summary.append(f"- {lane}: {observed['base']:,} -> {observed['head']:,}; H/B {observed['median_paired_ratio']:.6f}")
(evidence / "summary.md").write_text("\n".join(summary) + "\n")
print("\n".join(summary))
