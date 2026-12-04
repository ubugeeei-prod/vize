"""Strict native heap, ABBA and complete Callgrind-window guards."""
import re
import math
import statistics
import json
from pathlib import Path
import traceback

HEAP_FIELDS = ["calls", "requestedBytes", "incrementalPeakBytes"]
RECORDING_COUNTER = "atelier.dom.template.recorded_map"
LATENCY_QUARTETS = 6
LATENCY_T_CRITICAL = 2.570581835636305  # Two-sided Student-t 95%, df=5.
EXAMPLE = "recorded_sfc_cost_observer"
EXAMPLE_SOURCE = "crates/vize_atelier_sfc/examples/" + EXAMPLE + "/main.rs"
EXPECTED_PROFILE = {"opt_level": "3", "debuginfo": 0, "debug_assertions": False,
                    "overflow_checks": False, "test": False}


def build_environment(environment, target=None):
    allowed_target = "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER"
    forbidden = {"RUSTFLAGS", "CARGO_ENCODED_RUSTFLAGS", "RUSTDOCFLAGS", "CARGO_ENCODED_RUSTDOCFLAGS",
                 "RUSTC", "RUSTDOC", "RUSTC_WRAPPER", "RUSTC_WORKSPACE_WRAPPER", "RUSTC_BOOTSTRAP", "RUSTC_LOG"}
    for key, value in environment.items():
        if not value:
            continue
        assert key not in forbidden, "unexpected compiler environment: " + key
        assert not key.startswith("CARGO_PROFILE_"), "unexpected profile override: " + key
        assert not key.startswith("CARGO_BUILD_") or key == "CARGO_BUILD_JOBS", "unexpected build override: " + key
        if key.startswith("CARGO_TARGET_"):
            assert key in {allowed_target, "CARGO_TARGET_DIR"}, "unexpected target override: " + key
            if key == "CARGO_TARGET_DIR":
                assert target is not None and value == str(target), "foreign managed target"
    assert environment.get(allowed_target) == "clang"
    assert environment.get("CARGO_INCREMENTAL") == "0"
    assert environment.get("RUSTUP_TOOLCHAIN") == "1.100.0"
    assert environment.get("CARGO_BUILD_JOBS") == "4"


def fresh_target(target):
    assert not target.exists() and not target.is_symlink(), "target existed before this source build"
    target.mkdir()
    assert not list(target.iterdir())
    return {"path": str(target.resolve()), "existedBefore": False, "emptyBeforeFirstCargo": True}


def cargo_executable(output, metadata, root, target, metadata_target=None):
    root, target = root.resolve(strict=True), target.resolve(strict=True)
    assert Path(metadata["workspace_root"]).resolve() == root.resolve()
    assert Path(metadata["target_directory"]).resolve() == (metadata_target or target).resolve()
    packages = [package for package in metadata["packages"] if package["name"] == "vize_atelier_sfc"]
    assert len(packages) == 1
    package = packages[0]
    assert package["source"] is None and metadata["workspace_members"].count(package["id"]) == 1
    assert Path(package["manifest_path"]).resolve() == root / "crates/vize_atelier_sfc/Cargo.toml"
    targets = [item for item in package["targets"] if item["name"] == EXAMPLE]
    assert len(targets) == 1
    expected = targets[0]
    assert expected["kind"] == ["example"] and expected["crate_types"] == ["bin"]
    assert expected["edition"] == "2024" and Path(expected["src_path"]).resolve() == root / EXAMPLE_SOURCE
    rows = [json.loads(line) for line in output.splitlines() if line.strip()]
    finished = [row for row in rows if row.get("reason") == "build-finished"]
    assert len(finished) == 1 and finished[0]["success"] is True
    artifacts = [row for row in rows if row.get("reason") == "compiler-artifact"
                 and row.get("target", {}).get("name") == EXAMPLE]
    assert len(artifacts) == 1, "missing or duplicate actual executable artifact"
    artifact = artifacts[0]
    assert artifact["package_id"] == package["id"] and artifact["manifest_path"] == package["manifest_path"]
    assert artifact["target"] == expected and artifact["features"] == ["default", "native"]
    assert artifact["profile"] == EXPECTED_PROFILE and artifact["fresh"] is False
    executable = Path(artifact["executable"]).resolve(strict=True)
    assert executable.is_relative_to(target.resolve()) and executable.is_file(), "foreign executable artifact"
    assert executable == target / "ci-opt/examples" / EXAMPLE
    assert artifact["filenames"] == [artifact["executable"]]
    return executable, package, artifact


def run_with_final_custody(work, custody, manifest, report, save):
    original = None
    manifest.update(campaignComplete=False, finalCustodyAttempted=False, finalCustodyVerified=False,
                    primaryFailure=None, custodyFailures=[], costQualified=False, afterStatus="incomplete")
    try:
        work()
        manifest["campaignComplete"] = True
    except BaseException as error:
        original = error
        manifest["primaryFailure"] = {"type": type(error).__name__, "message": str(error),
                                      "traceback": "".join(traceback.format_exception(error))}
    finally:
        manifest["finalCustodyAttempted"] = True
        try:
            manifest["custodyFailures"] = custody()
        except BaseException as error:
            manifest["custodyFailures"] = [{"check": "final-custody", "type": type(error).__name__, "message": str(error)}]
        manifest["finalCustodyChecksPassed"] = not manifest["custodyFailures"]
        manifest["finalCustodyVerified"] = manifest["campaignComplete"] and manifest["finalCustodyChecksPassed"]
        manifest["costQualified"] = manifest["finalCustodyVerified"] and not report["failures"]
        manifest["afterStatus"] = ("incomplete" if not manifest["campaignComplete"] else
                                   "complete" if manifest["finalCustodyVerified"] else "custody-failed")
        try:
            save()
        except BaseException as error:
            manifest["custodyFailures"].append({"check": "save-final-evidence", "type": type(error).__name__, "message": str(error)})
            manifest.update(finalCustodyChecksPassed=False, finalCustodyVerified=False, costQualified=False,
                            afterStatus="custody-failed" if manifest["campaignComplete"] else "incomplete")
            if original is None:
                original = error
    if original is not None:
        raise original
    assert manifest["finalCustodyVerified"], "final source/artifact custody failed"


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


def custody_controls():
    import copy
    import tempfile
    valid_env = {"CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_LINKER": "clang",
                 "CARGO_INCREMENTAL": "0", "RUSTUP_TOOLCHAIN": "1.100.0", "CARGO_BUILD_JOBS": "4"}
    build_environment(valid_env)
    overrides = ["RUSTFLAGS", "RUSTC_WRAPPER", "CARGO_BUILD_TARGET", "CARGO_PROFILE_CI_OPT_OPT_LEVEL",
                 "CARGO_TARGET_X86_64_UNKNOWN_LINUX_GNU_RUSTFLAGS", "CARGO_TARGET_DIR"]
    for key in overrides:
        try:
            build_environment({**valid_env, key: "foreign"})
        except AssertionError:
            continue
        raise AssertionError("unexpected compiler/profile/target override accepted")
    with tempfile.TemporaryDirectory(prefix="recorded-sfc-custody-control-") as temporary:
        root = Path(temporary).resolve() / "source"
        root.mkdir()
        target = Path(temporary).resolve() / "target"
        fresh_target(target)
        try:
            fresh_target(target)
        except AssertionError:
            pass
        else:
            raise AssertionError("stale target accepted")
        executable = target / "ci-opt/examples" / EXAMPLE
        executable.parent.mkdir(parents=True)
        executable.write_bytes(b"synthetic artifact control only")
        expected_target = {"name": EXAMPLE, "kind": ["example"], "crate_types": ["bin"],
                           "src_path": str(root / EXAMPLE_SOURCE), "edition": "2024"}
        package = {"name": "vize_atelier_sfc", "id": "synthetic-source-id",
                   "source": None, "manifest_path": str(root / "crates/vize_atelier_sfc/Cargo.toml"), "targets": [expected_target]}
        metadata = {"workspace_root": str(root), "target_directory": str(target), "packages": [package],
                    "workspace_members": [package["id"]]}
        artifact = {"reason": "compiler-artifact", "package_id": package["id"],
                    "manifest_path": package["manifest_path"], "target": expected_target,
                    "features": ["default", "native"], "profile": EXPECTED_PROFILE,
                    "fresh": False, "executable": str(executable), "filenames": [str(executable)]}
        finished = {"reason": "build-finished", "success": True}
        def output(rows):
            return "\n".join(json.dumps(row) for row in rows)
        assert cargo_executable(output([artifact, finished]), metadata, root, target)[0] == executable
        bad = [[], [artifact, artifact], [{**artifact, "fresh": True}],
               [{**artifact, "package_id": "foreign"}], [{**artifact, "manifest_path": "foreign"}],
               [{**artifact, "features": ["default", "native", "foreign"]}],
               [{**artifact, "profile": {**EXPECTED_PROFILE, "opt_level": "0"}}],
               [{**artifact, "target": {**expected_target, "src_path": "foreign"}}],
               [{**artifact, "executable": str(root / "foreign")}],
               [{key: value for key, value in artifact.items() if key != "executable"}]]
        for rows in bad:
            try:
                cargo_executable(output(rows + [finished]), metadata, root, target)
            except (AssertionError, KeyError, OSError):
                continue
            raise AssertionError("missing/stale/foreign executable artifact accepted")
        try:
            cargo_executable(output([artifact]), metadata, root, target)
        except AssertionError:
            pass
        else:
            raise AssertionError("missing successful Cargo finish accepted")
        for bad_metadata in [{**metadata, "workspace_members": []},
                             {**metadata, "packages": [{**package, "source": "registry+foreign"}]}]:
            try:
                cargo_executable(output([artifact, finished]), bad_metadata, root, target)
            except AssertionError:
                continue
            raise AssertionError("foreign package source or workspace membership accepted")
    def crash(message):
        raise RuntimeError(message)
    for primary, final in [(True, False), (True, "raise"), (False, "raise"),
                           (True, "rows"), (False, "rows")]:
        manifest, report, saved, checked = {}, {"failures": []}, [], []
        def work():
            if primary:
                crash("original-campaign-failure")
        def custody():
            checked.append(True)
            if final == "raise":
                crash("final-custody-failure")
            if final == "rows":
                return [{"check": "source-mutation", "message": "changed source"}]
            return []
        try:
            run_with_final_custody(work, custody, manifest, report, lambda: saved.append(copy.deepcopy(manifest)))
        except (RuntimeError, AssertionError) as error:
            if primary:
                assert str(error) == "original-campaign-failure"
        else:
            raise AssertionError("partial or custody-failed campaign cleared")
        assert checked == [True] and len(saved) == 1
        assert manifest["finalCustodyAttempted"] and not manifest["finalCustodyVerified"] and not manifest["costQualified"]
        assert bool(manifest["primaryFailure"]) == primary
        assert bool(manifest["custodyFailures"]) == bool(final)
        if final == "rows":
            assert manifest["custodyFailures"] == [{"check": "source-mutation", "message": "changed source"}]
        if primary:
            assert manifest["afterStatus"] == "incomplete" and not manifest["campaignComplete"]
    manifest, report = {}, {"failures": [{"kind": "synthetic-measured-slowdown"}]}
    run_with_final_custody(lambda: None, lambda: [], manifest, report, lambda: None)
    assert manifest["campaignComplete"] and manifest["finalCustodyVerified"] and not manifest["costQualified"]
    try:
        reject_growth(report["failures"])
    except AssertionError:
        pass
    else:
        raise AssertionError("complete negative observation cleared")
    print("six override, one stale-target, thirteen Cargo-artifact/source and six finally/negative-observation controls passed")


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
    custody_controls()
