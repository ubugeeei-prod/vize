"""Diagnostic-only original Ir windows over immutable first 3838 partial images.

The missing original head definition guard remains red. No rebuild, latency or
heap credit; pinned e1c is used only for byte-identical original BASE packets.
"""
import json
import re
from pathlib import Path
import sys
from bindings import finish, final_gate, sha
from custody import Campaign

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
    source, out = [Path(value).resolve() for value in sys.argv[1:3]]
    out.mkdir(parents=True, exist_ok=False)
    campaign = Campaign(source, out, Path(__file__).resolve())
    raw, preserved, manifest = campaign.raw, campaign.preserved, campaign.manifest
    command = campaign.command
    observations, failures = [], []

    def save():
        manifest["rawFiles"] = sorted(str(path.relative_to(out)) for path in raw.iterdir() if path.is_file())
        manifest["retainedFileSet"] = sorted(str(path.relative_to(out)) for path in out.rglob("*") if path.is_file())
        (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        (out / "report.json").write_text(json.dumps({"manifest": manifest, "observations": observations, "failures": failures}, indent=2) + "\n")

    def work():
        inputs = campaign.initialize()
        report, symbols = campaign.oracle, campaign.symbols
        assert not campaign.custody("before-windows"), "before-window source/image custody unproved"
        manifest["sourceAndImageCustodyBeforeWindows"] = True
        # All60 current raw/erased cases on BOTH ordinary binaries precede ANY Ir window.
        for erased in [False, True]:
            expected_outputs = campaign.goldens[erased]
            assert [name for name, _ in expected_outputs] == [name for name, _ in inputs]
            for side in ["base", "head"]:
                actual = command(f"verify-{erased}-{side}", [str(preserved / f"{side}-latency"), "verify", str(preserved / "inputs.json"), str(erased).lower()])
                assert json.loads(actual) == expected_outputs, "every current output byte must match original BASE packets"
        manifest["packetsVerifiedBeforeIr"] = True
        manifest["currentPacketPairsVerified"] = 60
        save()
        for erased in [False, True]:
            variant = report["erasure"] if erased else report
            assert variant["options"] == {"target": "dom", "sourceMap": False, "eraseTypes": erased}
            assert len(variant["outputHashes"]) == 30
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

    save()
    finish(work, lambda: campaign.custody("final"), manifest, save)
    # Both original cost cells and all eight standalone-positive extent guards remain mandatory.
    final_gate(failures, campaign.boundaries)
    raise AssertionError("diagnostic-only controller gives no original heap or latency qualification")


if __name__ == "__main__":
    if not __debug__:
        raise RuntimeError("optimized Python disables custody assertions")
    if sys.argv[1:] == ["--self-test"]:
        self_test()
        from controls import self_test as custody_controls
        custody_controls()
    else:
        main()
