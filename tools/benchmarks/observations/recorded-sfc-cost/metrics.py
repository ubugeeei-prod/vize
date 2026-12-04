"""Strict native heap, ABBA and complete Callgrind-window guards."""
import re
import math
import statistics

HEAP_FIELDS = ["calls", "requestedBytes", "incrementalPeakBytes"]
RECORDING_COUNTER = "atelier.dom.template.recorded_map"
LATENCY_QUARTETS = 6
LATENCY_T_CRITICAL = 2.570581835636305  # Two-sided Student-t 95%, df=5.


def positive_cells(kind, identity, before, after):
    return [{"kind": kind, **identity, "field": field, "base": value,
             "head": after[field], "delta": after[field] - value}
            for field, value in before.items() if after[field] > value]


def reject_growth(failures):
    assert not failures, f"{len(failures)} unqualified cost/coverage cells; every failed row retained"


def latency_estimate(rows):
    assert len(rows) == LATENCY_QUARTETS
    assert all(type(row[key]) is int and row[key] > 0
               for row in rows for key in ["baseNs", "headNs"])
    logs = [math.log(row["headNs"] / row["baseNs"]) for row in rows]
    mean = statistics.mean(logs)
    error = statistics.stdev(logs) / math.sqrt(LATENCY_QUARTETS)
    lower, upper = mean - LATENCY_T_CRITICAL * error, mean + LATENCY_T_CRITICAL * error
    slower = sum(row["headNs"] > row["baseNs"] for row in rows)
    faster = sum(row["headNs"] < row["baseNs"] for row in rows)
    # A directional classification requires both the fixed interval and at
    # least five of six quartet signs; everything else stays unqualified.
    verdict = "uncertain"
    if lower > 0 and slower >= 5:
        verdict = "coherent-slowdown"
    elif upper < 0 and faster >= 5:
        verdict = "evidence-of-no-slowdown"
    return {"quartets": LATENCY_QUARTETS, "df": 5, "confidence": 0.95,
            "tCritical": LATENCY_T_CRITICAL, "logRatios": logs, "meanLogRatio": mean,
            "standardError": error, "intervalLogRatio": [lower, upper],
            "ratio": math.exp(mean), "intervalRatio": [math.exp(lower), math.exp(upper)],
            "slowerQuartets": slower, "fasterQuartets": faster,
            "equalQuartets": LATENCY_QUARTETS - slower - faster, "verdict": verdict}


def latency_failures(identity, estimate):
    return [] if estimate["verdict"] == "evidence-of-no-slowdown" else [
        {"kind": "latency-hold", **identity, "verdict": estimate["verdict"], "estimate": estimate}]


def recording_proof(row, packet, identity):
    assert set(row) == {"id", "recordedMaps", "counters", "packet"}
    assert row["id"] == packet["id"] == identity and row["packet"] == packet
    assert type(row["recordedMaps"]) is int and row["recordedMaps"] == 1
    counters = [entry for entry in row["counters"] if entry["name"] == RECORDING_COUNTER]
    assert len(counters) == 1 and type(counters[0]["total"]) is int and counters[0]["total"] == 1


def heap_window(row, identity, phase):
    assert set(row) == set(HEAP_FIELDS + ["id", "phase", "initialLiveBytes", "absolutePeakBytes"])
    assert (row["id"], row["phase"]) == (identity, phase)
    for key in HEAP_FIELDS + ["initialLiveBytes", "absolutePeakBytes"]:
        assert type(row[key]) is int and row[key] >= 0
    assert all(row[key] > 0 for key in HEAP_FIELDS), "missing or zero native heap window"
    assert row["absolutePeakBytes"] - row["initialLiveBytes"] == row["incrementalPeakBytes"]
    assert row["requestedBytes"] >= row["incrementalPeakBytes"]


def instruction_count(content, symbol=None, require_positive=True):
    events = re.findall(r"^events: (.+)$", content, re.M)
    summaries = re.findall(r"^summary: ([0-9 ]+)$", content, re.M)
    totals = re.findall(r"^totals: ([0-9 ]+)$", content, re.M)
    positions = re.findall(r"^positions: (.+)$", content, re.M)
    assert len(events) == len(summaries) == len(totals) == len(positions) == 1
    values = list(map(int, summaries[0].split()))
    footer = list(map(int, totals[0].split()))
    assert events[0].split() == ["Ir"] and len(values) == len(footer) == 1
    count = values[0]
    assert count == footer[0], "compile-return header/footer disagree"
    exclusive, association = 0, False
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
    assert exclusive == count, "exclusive instruction rows disagree with totals"
    if require_positive:
        assert count > 0, "empty native instruction window"
    if symbol is not None:
        assert any(line.startswith("desc:") and "after" in line and symbol in line
                   for line in content.splitlines()), "foreign compile-return trigger"
    return count


def run_packet(row, identity, mode, phase):
    warmups, measured = (0, 1) if phase == "cold" else (5, 16 if mode == "latency" else 8)
    assert set(row) == {"id", "mode", "phase", "warmupCalls", "measuredCalls", "nanos"}
    assert (row["id"], row["mode"], row["phase"], row["warmupCalls"], row["measuredCalls"]) == (
        identity, mode, phase, warmups, measured)
    assert len(row["nanos"]) == (measured if mode == "latency" else 0)
    assert all(type(value) is int and value > 0 for value in row["nanos"])
    return warmups, measured


def self_test():
    row = {"id": "a", "phase": "cold", "initialLiveBytes": 100,
           "absolutePeakBytes": 112, "incrementalPeakBytes": 12, "calls": 3, "requestedBytes": 20}
    heap_window(row, "a", "cold")
    invalid = [{key: value for key, value in row.items() if key != "calls"},
               {**row, "calls": 0}, {**row, "incrementalPeakBytes": 11},
               {**row, "id": "foreign"}, {**row, "requestedBytes": "20"}]
    for bad in invalid:
        try:
            heap_window(bad, "a", "cold")
        except (AssertionError, KeyError):
            continue
        raise AssertionError("invalid heap window accepted")
    packet = {"id": "a", "result": {"Ok": {"code": "code", "map": {"version": 3}}}}
    proof = {"id": "a", "recordedMaps": 1, "counters": [{"name": RECORDING_COUNTER, "total": 1}], "packet": packet}
    recording_proof(proof, packet, "a")
    invalid_proofs = [{key: value for key, value in proof.items() if key != "recordedMaps"},
                      {**proof, "recordedMaps": 0}, {**proof, "recordedMaps": True},
                      {**proof, "counters": []}, {**proof, "id": "foreign"}]
    for bad in invalid_proofs:
        try:
            recording_proof(bad, packet, "a")
        except (AssertionError, KeyError):
            continue
        raise AssertionError("missing or foreign actual recording proof accepted")
    good = ("positions: line\nevents: Ir\nsummary: 21\n"
            "desc: Trigger: after call to recorded_sfc_compile\n"
            "fn=recorded_sfc_compile\n1 12\ncfn=helper\ncalls=1 1\n1 9\n"
            "fn=helper\n1 9\ntotals: 21\n")
    assert instruction_count(good, "recorded_sfc_compile") == 21
    invalid_ir = [good.replace("21", "0").replace("1 12", "1 0").replace("1 9", "1 0"),
                  good.replace("Ir", "Dr"), good.replace("recorded_sfc_compile", "foreign"),
                  good + "summary: 2\n", good.replace("totals: 21", "totals: 22"),
                  good.replace("1 12", "1 11")]
    for bad in invalid_ir:
        try:
            instruction_count(bad, "recorded_sfc_compile")
        except AssertionError:
            continue
        raise AssertionError("invalid complete instruction window accepted")
    reject_growth([])
    for field in HEAP_FIELDS + ["Ir"]:
        failures = positive_cells("control", {"id": "a"}, {field: 10}, {field: 11})
        assert failures == [{"kind": "control", "id": "a", "field": field,
                             "base": 10, "head": 11, "delta": 1}]
        try:
            reject_growth(failures)
        except AssertionError:
            continue
        raise AssertionError("positive cost was not retained and rejected")
    for ratios, verdict in [([1.25] * 6, "coherent-slowdown"),
                            ([0.8] * 6, "evidence-of-no-slowdown"),
                            ([1.01, 0.99] * 3, "uncertain"), ([1.0] * 6, "uncertain")]:
        rows = [{"baseNs": 100_000, "headNs": round(100_000 * ratio)} for ratio in ratios]
        estimate = latency_estimate(rows)
        assert estimate["verdict"] == verdict
        failures = latency_failures({"id": "a", "phase": "warm"}, estimate)
        if verdict == "evidence-of-no-slowdown":
            reject_growth(failures)
        else:
            assert len(failures) == 1 and failures[0]["estimate"] == estimate
            try:
                reject_growth(failures)
            except AssertionError:
                continue
            raise AssertionError("slowdown or uncertainty was cleared")
    print("five heap, five recording, six instruction, four positive-cost, four latency-verdict controls passed")
