"""Fixed paired observer protocol; every round and complete output is retained."""

import hashlib
import json
import math
import os
from pathlib import Path
import random
import statistics
import subprocess
import time

BASE = "7b86a16a69e9e6c0e8c7e6b783c2963c2e91f674"
HEAD = "d918ae420ca52261c7cbe72dcc82bb182c91909f"
OBSERVER = "17af4279aaf194226325c7268def05e67a5f2d545bb5dfde9b160113a641b8c7"
REFERENCE = "bce6813137fd397511a9d4b925b06a69b872b805a00ab32736b0aa6b3a874886"
CASES = ["plain", "mixed", "slots"]
TARGETS = ["native-vdom", "babel-vdom", "vapor", "vdom-ssr", "vapor-ssr"]
FIELDS = ["case", "target", "source", "code", "iterationsPerSample"]
SEED = 12477
COMPILERS = {"cargo", "cargo-clippy", "rustc", "clippy-driver", "rust-lld",
             "clang", "clang++", "ld", "ld64", "lld", "cc", "c++", "gcc", "cc1", "cc1plus"}


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def now():
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def write(path, value):
    Path(path).write_text(json.dumps(value, indent=2) + "\n")


def compilers():
    found = []
    for line in subprocess.check_output(["ps", "-eo", "pid=,ppid=,comm="], text=True).splitlines():
        fields = line.strip().split(None, 2)
        if len(fields) == 3 and Path(fields[2]).name in COMPILERS:
            found.append({"pid": int(fields[0]), "parentPid": int(fields[1]), "command": fields[2]})
    return found


def plan():
    ab_orders = [["base", "head"] for _ in range(6)] + [["head", "base"] for _ in range(6)]
    aa_orders = [["base", "head"] for _ in range(3)] + [["head", "base"] for _ in range(3)]
    random.Random(SEED).shuffle(ab_orders)
    random.Random(SEED + 2).shuffle(aa_orders)
    positions = [0, 0, 1, 1, 2, 2]
    random.Random(SEED + 3).shuffle(positions)
    result = []
    ab_index = 0
    for block in range(6):
        kinds = ["ab", "ab"]
        kinds.insert(positions[block], "aa")
        for kind in kinds:
            index = ab_index if kind == "ab" else block
            order = ab_orders[index] if kind == "ab" else aa_orders[index]
            result.append({"block": block, "kind": kind, "index": index, "order": order})
            ab_index += kind == "ab"
    return result


def validate_rows(rows, reference, accepted=None):
    assert len(rows) == 15, "all fifteen original workloads are required"
    assert [(row["case"], row["target"]) for row in rows] == [
        (case, target) for case in CASES for target in TARGETS]
    assert reference["head"] == BASE and reference["observerSourceSha256"] == OBSERVER
    assert len(reference["rows"]) == 15
    observed = []
    for row, original in zip(rows, reference["rows"]):
        assert (row["case"], row["target"], row["source"]) == (
            original["case"], original["target"], original["source"])
        assert row["iterationsPerSample"] == 500
        assert len(row["samplesNs"]) == 3 and all(
            type(value) is int and value > 0 for value in row["samplesNs"])
        assert hashlib.sha256(row["code"].encode()).hexdigest() == original["outputs"]["head"], (
            "no legacy code delta is admitted", row["case"], row["target"])
        observed.append({field: row[field] for field in FIELDS})
    if accepted is not None:
        assert observed == accepted, "full code/source/iteration fields must exactly match baseline"
    return observed


def interval(values, randomizer):
    draws = sorted(statistics.median([randomizer.choice(values) for _ in values])
                   for _ in range(5000))
    return [draws[125], draws[4875]]


def summarize(raw):
    assert raw["status"] == "complete" and len(raw["pairs"]) == 18
    randomizer = random.Random(SEED + 1)
    rows = []
    for index, original in enumerate(raw["acceptedOutputs"]):
        ratios, nulls, base_ns, head_ns = [], [], [], []
        for pair in raw["pairs"]:
            base = pair["runs"]["base"]["rows"][index]
            head = pair["runs"]["head"]["rows"][index]
            ratio = statistics.mean(head["samplesNs"]) / statistics.mean(base["samplesNs"])
            (ratios if pair["kind"] == "ab" else nulls).append(ratio)
            if pair["kind"] == "ab":
                base_ns.extend(value / 500 for value in base["samplesNs"])
                head_ns.extend(value / 500 for value in head["samplesNs"])
        assert len(ratios) == 12 and len(nulls) == 6
        rows.append({"case": original["case"], "target": original["target"],
                     "baseMedianNs": statistics.median(base_ns), "headMedianNs": statistics.median(head_ns),
                     "pairedMedianRatio": statistics.median(ratios), "pairedRatio95CI": interval(ratios, randomizer),
                     "aaMedianRatio": statistics.median(nulls), "aaRatio95CI": interval(nulls, randomizer),
                     "aaRatioRange": [min(nulls), max(nulls)], "pairedRatios": ratios, "aaRatios": nulls})
    backends = []
    for target in TARGETS:
        group = [row for row in rows if row["target"] == target]
        ratios = [math.exp(statistics.mean(math.log(row["pairedRatios"][i]) for row in group)) for i in range(12)]
        nulls = [math.exp(statistics.mean(math.log(row["aaRatios"][i]) for row in group)) for i in range(6)]
        backends.append({"target": target, "pairedMedianRatio": statistics.median(ratios),
                         "pairedRatio95CI": interval(ratios, randomizer), "aaMedianRatio": statistics.median(nulls),
                         "aaRatio95CI": interval(nulls, randomizer), "aaRatioRange": [min(nulls), max(nulls)],
                         "pairedRatios": ratios, "aaRatios": nulls})
    return {"rows": rows, "backends": backends,
            "method": {"abPairs": 12, "aaPairs": 6, "samplesPerRow": 3, "callsPerSample": 500,
                       "warmupCallsPerRowPerRun": 50, "orderSeed": SEED, "bootstrapSeed": SEED + 1,
                       "controlOrderSeed": SEED + 2, "controlPositionSeed": SEED + 3,
                       "orderBalance": "six AB / six BA; three A/A pseudo-orders in each direction",
                       "interleaving": "six blocks, each with two comparisons and one seeded-position A/A control",
                       "bootstrapDraws": 5000, "statistic": "median paired ratio of three-sample means",
                       "confidenceInterval": "bootstrap median percentiles, indices 125 and 4875 of 5000",
                       "backendAggregation": "per-pair geometric mean across the three old workloads",
                       "retries": 0, "excludedRounds": 0, "allowedCodeDeltas": 0},
            "speedupClaim": False, "scope": "unchanged legacy workloads only; no RenderExpr-only A/B benefit claim"}


def markdown(summary):
    lines = ["Ratio is candidate / accepted baseline. No speedup claim or allowed legacy output delta.",
             "", "| Workload | Backend | Base us | Candidate us | Ratio | 95% CI | A/A range |",
             "| --- | --- | ---: | ---: | ---: | --- | --- |"]
    for row in summary["rows"]:
        low, high = row["pairedRatio95CI"]
        aa_low, aa_high = row["aaRatioRange"]
        lines.append(f"| {row['case']} | {row['target']} | {row['baseMedianNs']/1000:.3f} | "
                     f"{row['headMedianNs']/1000:.3f} | {row['pairedMedianRatio']:.4f} | "
                     f"[{low:.4f}, {high:.4f}] | [{aa_low:.4f}, {aa_high:.4f}] |")
    lines += ["", "| Backend (three workloads) | Ratio | 95% CI | A/A range |",
              "| --- | ---: | --- | --- |"]
    for row in summary["backends"]:
        low, high = row["pairedRatio95CI"]
        aa_low, aa_high = row["aaRatioRange"]
        lines.append(f"| {row['target']} | {row['pairedMedianRatio']:.4f} | [{low:.4f}, {high:.4f}] | "
                     f"[{aa_low:.4f}, {aa_high:.4f}] |")
    return "\n".join(lines) + "\n"


def campaign(out, binaries, reference, provenance):
    assert not (out / "raw.json").exists(), "never overwrite a timing attempt"
    planned = {"baselineCommit": BASE, "candidateCommit": HEAD, "observerSourceSha256": OBSERVER,
               "comparisonOrderSeed": SEED, "controlOrderSeed": SEED + 2, "controlPositionSeed": SEED + 3,
               "plannedPairs": plan()}
    with (out / "plan.json").open("x") as stream:
        stream.write(json.dumps(planned, indent=2) + "\n")
    print("Immutable preregistered timing plan:\n" + json.dumps(planned, indent=2), flush=True)
    raw = {"schema": "vize.jsx-render-expression-profile.raw.v1", "baselineCommit": BASE, "candidateCommit": HEAD,
           "observerSourceSha256": OBSERVER, "provenance": provenance, "plannedPairs": planned["plannedPairs"],
           "planSha256": sha(out / "plan.json"), "pairs": [],
           "equalityFields": FIELDS, "acceptedOutputs": None, "status": "running", "startUtc": now(),
           "loadAtStart": list(os.getloadavg()), "timedCallsPlanned": 810000}
    write(out / "raw.json", raw)
    try:
        for item in raw["plannedPairs"]:
            pair = {**item, "runs": {}}
            raw["pairs"].append(pair)
            for side in item["order"]:
                binary = side if item["kind"] == "ab" else "base"
                name = f"{item['kind']}-{item['index']:02d}-{side}"
                packet = out / (name + ".json")
                assert not packet.exists(), "never overwrite a round"
                run = {"binary": binary, "startUtc": now(), "loadBefore": list(os.getloadavg()),
                       "compilersBefore": compilers()}
                pair["runs"][side] = run
                write(out / "raw.json", raw)
                assert not run["compilersBefore"], "a compiler is active before timing"
                env = os.environ.copy()
                env["VIZE_JSX_CHILD_VALUE_PROFILE_CAPTURE"] = str(packet)
                started = time.monotonic_ns()
                result = subprocess.run([str(binaries[binary]), "--exact", "capture_child_value_compiler_profile",
                                         "--test-threads=1"], capture_output=True, text=True, env=env)
                (out / (name + ".stdout")).write_text(result.stdout)
                (out / (name + ".stderr")).write_text(result.stderr)
                run.update({"returnCode": result.returncode, "wallNs": time.monotonic_ns() - started,
                            "finishUtc": now(), "loadAfter": list(os.getloadavg()), "compilersAfter": compilers()})
                if packet.exists():
                    run.update({"packet": packet.name, "packetSha256": sha(packet)})
                    write(out / "raw.json", raw)
                    run["rows"] = json.loads(packet.read_text())
                write(out / "raw.json", raw)
                result.check_returncode()
                accepted = validate_rows(run["rows"], reference, raw["acceptedOutputs"])
                if raw["acceptedOutputs"] is None:
                    raw["acceptedOutputs"] = accepted
                run["allOutputsExactlyEqualAcceptedBaseline"] = True
                write(out / "raw.json", raw)
                assert not run["compilersAfter"], "compiler appeared during timing; retain the round and stop"
            print(f"retained {item['kind']} pair {item['index'] + 1}: {item['order']}", flush=True)
        raw["status"] = "complete"
    except BaseException as error:
        raw.update({"status": "stopped", "stopReason": repr(error)})
        raise
    finally:
        raw.update({"finishUtc": now(), "loadAtFinish": list(os.getloadavg())})
        write(out / "raw.json", raw)
    summary = {**summarize(raw), "baselineCommit": BASE, "candidateCommit": HEAD, "observerSourceSha256": OBSERVER,
               "provenance": provenance, "rawEvidenceSha256": sha(out / "raw.json")}
    write(out / "summary.json", summary)
    text = markdown(summary)
    (out / "summary.md").write_text(text)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with Path(os.environ["GITHUB_STEP_SUMMARY"]).open("a") as stream:
            stream.write(text)
