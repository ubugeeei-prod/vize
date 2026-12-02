"""Protocol checks use synthetic packets; they perform no compiler measurements."""

from collections import Counter
from contextlib import redirect_stdout
from copy import deepcopy
import hashlib
from io import StringIO
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from protocol import BASE, CASES, OBSERVER, TARGETS, campaign, plan, sha, summarize, validate_rows


def fixture():
    rows = [{"case": case, "target": target, "source": f"source {case}",
             "code": f"complete output {case} {target}", "iterationsPerSample": 500,
             "samplesNs": [1000, 1000, 1000]} for case in CASES for target in TARGETS]
    reference = {"head": BASE, "observerSourceSha256": OBSERVER,
                 "rows": [{"case": row["case"], "target": row["target"], "source": row["source"],
                           "outputs": {"head": hashlib.sha256(row["code"].encode()).hexdigest()}}
                          for row in rows]}
    return rows, reference


class StrictLegacyOutputs(unittest.TestCase):
    def test_all_fifteen_outputs_and_only_timing_variation_are_admitted(self):
        rows, reference = fixture()
        accepted = validate_rows(rows, reference)
        changed_timings = deepcopy(rows)
        changed_timings[0]["samplesNs"] = [2000, 1, 3000]
        self.assertEqual(validate_rows(changed_timings, reference, accepted), accepted)
        self.assertEqual(len(accepted), 15)

    def test_no_code_change_is_admitted_in_any_legacy_family(self):
        rows, reference = fixture()
        accepted = validate_rows(rows, reference)
        for index, row in enumerate(rows):
            with self.subTest(case=row["case"], target=row["target"]):
                changed = deepcopy(rows)
                changed[index]["code"] += " "
                with self.assertRaises(AssertionError):
                    validate_rows(changed, reference, accepted)

    def test_missing_reordered_source_iteration_and_sample_changes_fail(self):
        rows, reference = fixture()
        variants = [rows[:-1], [rows[1], rows[0], *rows[2:]]]
        for field, value in [("source", "different authored source"), ("iterationsPerSample", 499),
                             ("samplesNs", [1000, 1000]), ("samplesNs", [1000, 0, 1000])]:
            changed = deepcopy(rows)
            changed[0][field] = value
            variants.append(changed)
        for changed in variants:
            with self.subTest(changed=changed[0]):
                with self.assertRaises(AssertionError):
                    validate_rows(changed, reference)

    def test_exact_comparison_is_required_even_if_hash_reference_were_replaced(self):
        rows, reference = fixture()
        accepted = validate_rows(rows, reference)
        rows[0]["code"] += "altered"
        reference["rows"][0]["outputs"]["head"] = hashlib.sha256(rows[0]["code"].encode()).hexdigest()
        with self.assertRaises(AssertionError):
            validate_rows(rows, reference, accepted)


class RetainedRounds(unittest.TestCase):
    def test_preregistered_plan_is_exact_balanced_and_interleaves_controls(self):
        planned = plan()
        self.assertEqual(planned, plan())
        self.assertEqual([row["index"] for row in planned if row["kind"] == "ab"], list(range(12)))
        self.assertEqual([row["index"] for row in planned if row["kind"] == "aa"], list(range(6)))
        self.assertEqual(
            [(row["block"], row["kind"], row["index"], "".join(side[0] for side in row["order"]))
             for row in planned],
            [(0, "aa", 0, "bh"), (0, "ab", 0, "hb"), (0, "ab", 1, "bh"),
             (1, "ab", 2, "hb"), (1, "ab", 3, "hb"), (1, "aa", 1, "bh"),
             (2, "aa", 2, "bh"), (2, "ab", 4, "bh"), (2, "ab", 5, "hb"),
             (3, "ab", 6, "bh"), (3, "ab", 7, "bh"), (3, "aa", 3, "hb"),
             (4, "ab", 8, "bh"), (4, "aa", 4, "hb"), (4, "ab", 9, "hb"),
             (5, "ab", 10, "hb"), (5, "aa", 5, "hb"), (5, "ab", 11, "bh")])
        for kind, count in [("ab", 6), ("aa", 3)]:
            self.assertEqual(Counter(tuple(row["order"]) for row in planned if row["kind"] == kind),
                             {("base", "head"): count, ("head", "base"): count})
        control_positions = []
        for block in range(6):
            rows = planned[block * 3:block * 3 + 3]
            self.assertTrue(all(row["block"] == block for row in rows))
            self.assertEqual(Counter(row["kind"] for row in rows), {"ab": 2, "aa": 1})
            control_positions.append(next(index for index, row in enumerate(rows) if row["kind"] == "aa"))
        self.assertEqual(Counter(control_positions), {0: 2, 1: 2, 2: 2})

    def test_summary_keeps_slowdown_and_all_null_variation(self):
        rows, reference = fixture()
        raw = {"status": "complete", "acceptedOutputs": validate_rows(rows, reference), "pairs": []}
        null_ratios = [0.8, 0.9, 1.0, 1.0, 1.1, 1.2]
        for item in plan():
            ratio = 2 if item["kind"] == "ab" else null_ratios[item["index"]]
            base, head = deepcopy(rows), deepcopy(rows)
            for row in head:
                row["samplesNs"] = [round(1000 * ratio)] * 3
            raw["pairs"].append({**item, "runs": {"base": {"rows": base}, "head": {"rows": head}}})
        summary = summarize(raw)
        self.assertEqual(len(summary["rows"]), 15)
        self.assertEqual(len(summary["backends"]), 5)
        for row in summary["rows"] + summary["backends"]:
            self.assertAlmostEqual(row["pairedMedianRatio"], 2)
            self.assertAlmostEqual(row["pairedRatio95CI"][0], 2)
            self.assertAlmostEqual(row["pairedRatio95CI"][1], 2)
            self.assertEqual(len(row["pairedRatios"]), 12)
            self.assertEqual(len(row["aaRatios"]), 6)
            for actual, expected in zip(row["aaRatios"], null_ratios):
                self.assertAlmostEqual(actual, expected)
            self.assertAlmostEqual(row["aaRatioRange"][0], 0.8)
            self.assertAlmostEqual(row["aaRatioRange"][1], 1.2)
        self.assertFalse(summary["speedupClaim"])
        self.assertEqual(summary["method"]["excludedRounds"], 0)


class SyntheticCampaign(unittest.TestCase):
    def observe(self, root, mutation=None):
        rows, reference = fixture()
        invocations = []

        def capture(command, **kwargs):
            self.assertEqual(json.loads((root / "plan.json").read_text())["plannedPairs"], plan())
            invocations.append(command)
            packet = deepcopy(rows)
            if mutation:
                mutation(packet)
            Path(kwargs["env"]["VIZE_JSX_CHILD_VALUE_PROFILE_CAPTURE"]).write_text(json.dumps(packet))
            return subprocess.CompletedProcess(command, 0, stdout="retained observer stdout", stderr="")

        with redirect_stdout(StringIO()), \
                patch("protocol.subprocess.run", side_effect=capture), patch("protocol.compilers", return_value=[]), \
                patch.dict("os.environ", {"GITHUB_STEP_SUMMARY": ""}):
            campaign(root, {"base": Path("/fake/base"), "head": Path("/fake/head")}, reference, {})
        return invocations

    def test_all_rounds_are_saved_and_aa_uses_only_baseline(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            calls = self.observe(root)
            raw = json.loads((root / "raw.json").read_text())
            self.assertEqual(raw["status"], "complete")
            self.assertEqual(len(raw["pairs"]), 18)
            self.assertEqual(len(calls), 36)
            self.assertEqual(raw["plannedPairs"], plan())
            self.assertEqual(raw["planSha256"], sha(root / "plan.json"))
            self.assertEqual(sum(call[0] == "/fake/base" for call in calls), 24)
            self.assertEqual(sum(call[0] == "/fake/head" for call in calls), 12)
            for pair in raw["pairs"]:
                self.assertEqual(list(pair["runs"]), pair["order"])
                for side, run in pair["runs"].items():
                    self.assertEqual(run["binary"], side if pair["kind"] == "ab" else "base")
                    self.assertEqual(len(run["rows"]), 15)
                    self.assertTrue((root / run["packet"]).is_file())
            self.assertTrue((root / "summary.json").is_file())

    def test_bad_slot_output_stops_first_attempt_and_preserves_packet(self):
        def changed_slot(rows):
            rows[10]["code"] += "altered slot output"

        with TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaises(AssertionError):
                self.observe(root, changed_slot)
            raw = json.loads((root / "raw.json").read_text())
            self.assertEqual(raw["status"], "stopped")
            self.assertEqual(len(raw["pairs"]), 1)
            runs = raw["pairs"][0]["runs"]
            self.assertEqual(len(runs), 1)
            run = next(iter(runs.values()))
            self.assertTrue(run["rows"][10]["code"].endswith("altered slot output"))
            self.assertTrue((root / run["packet"]).is_file())
            self.assertFalse((root / "summary.json").exists())


if __name__ == "__main__":
    unittest.main()
