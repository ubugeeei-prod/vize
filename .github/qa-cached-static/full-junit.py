import hashlib
import json
import pathlib
import sys
import xml.etree.ElementTree as ET

root = pathlib.Path(sys.argv[1])
reports = list(root.glob("target-*-junit.xml"))
assert reports, "actual full JUnit required"
observations = []
for report in reports:
    cases = list(ET.parse(report).getroot().iter("testcase"))
    active = [case for case in cases if case.find("skipped") is None]
    failed = [case for case in active if case.find("failure") is not None or case.find("error") is not None]
    skipped = [case.attrib for case in cases if case.find("skipped") is not None]
    original = [case for case in active if case.attrib.get("name") == "l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack" and "vize_atelier_dom" in case.attrib.get("classname", "")]
    row = {"path": report.name, "sha256": hashlib.sha256(report.read_bytes()).hexdigest(), "executed": len(active), "failed": [case.attrib for case in failed], "skipped": skipped, "originalExecuted": len(original), "completeCases": [case.attrib for case in cases]}
    observations.append(row)
    (root / "full-junit-result.json").write_text(json.dumps(observations, indent=2) + "\n")
    assert len(active) > 20000, "an entire ordinary workspace run, not selected/stale one-case JUnit"
    assert len(original) == 1 and not failed
