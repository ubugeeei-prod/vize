import json
import pathlib
import sys
import xml.etree.ElementTree as ET

root = pathlib.Path(sys.argv[1])
world = sys.argv[2]
target = "l4_recorded_links::recorded_cached_trees_keep_deep_links_on_a_small_stack"
paths = list(root.glob("target-*-junit.xml"))
assert paths, "no fresh JUnit"
observations = []
for path in paths:
    cases = list(ET.parse(path).getroot().iter("testcase"))
    active = [case for case in cases if case.find("skipped") is None]
    skipped = [case for case in cases if case.find("skipped") is not None]
    assert len(cases) == 1 and len(skipped) == 0, (path, len(cases), len(skipped))
    assert len(active) == 1, (path, len(active))
    case = active[0]
    assert case.attrib["name"] == target
    assert "vize_atelier_dom" in case.attrib.get("classname", "")
    failures = [node.tag for node in case if node.tag in ["failure", "error"]]
    observations.append({"path": path.name, "attributes": case.attrib, "failures": failures, "cases": len(cases), "active": len(active), "skipped": len(skipped)})
exit_code = int((root / "coverage.exit").read_text())
log = (root / "coverage.stderr").read_text() + (root / "coverage.stdout").read_text()
if world == "before":
    assert exit_code == 100, exit_code
    assert "has overflowed its stack" in log and "SIGABRT" in log and target in log
    assert all(row["failures"] for row in observations)
else:
    assert exit_code == 0, exit_code
    assert all(not row["failures"] for row in observations)
receipt = {"world": world, "commandExit": exit_code, "junit": observations, "scope": "exact original case; not full coverage qualification"}
(root / "correctness.json").write_text(json.dumps(receipt, indent=2) + "\n")
print(json.dumps(receipt))
