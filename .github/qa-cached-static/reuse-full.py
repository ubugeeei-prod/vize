#!/usr/bin/env python3
"""Verify and retain the completed original full workload, never the failed cost."""
import hashlib
import io
import json
import os
import pathlib
import subprocess
import tarfile
import xml.etree.ElementTree as ET
import zipfile

out = pathlib.Path(os.environ["CACHED_STATIC_OUT"])
driver = pathlib.Path(os.environ["CACHED_STATIC_DRIVER"])
recipe = json.loads((driver / "recipe.json").read_text())
prior = recipe["fullAfterReuse"]

def gh(suffix):
    return subprocess.check_output(["gh", "api", "repos/ubugeeei-prod/vize/" + suffix])

def archive(key):
    artifact = prior[key + "Artifact"]
    expected = prior[key + "ArtifactSha256"]
    metadata = json.loads(gh("actions/artifacts/" + str(artifact)))
    assert metadata["workflow_run"]["id"] == prior["run"]
    assert metadata["workflow_run"]["head_sha"] == prior["driver"]
    assert metadata["expired"] is False
    assert metadata["digest"] == "sha256:" + expected
    data = gh("actions/artifacts/" + str(artifact) + "/zip")
    assert hashlib.sha256(data).hexdigest() == expected
    return zipfile.ZipFile(io.BytesIO(data))

run = json.loads(gh("actions/runs/" + str(prior["run"])))
assert run["head_sha"] == prior["driver"]
assert run["status"] == "completed" and run["conclusion"] == "failure"
assert run["run_attempt"] == 1
summary = archive("summary")
full_bytes = summary.read("full-after-result.json")
full = json.loads(full_bytes)
assert full["source"] == recipe["after"] == prior["source"]
assert full["driverCommit"] == prior["driver"]
assert full["command"] == recipe["fullAfterTask"]
assert full["commandExit"] == full["verifyNonemptyExit"] == full["junitCheckExit"] == 0
assert full["summaryPresent"] is True
assert len(full["junit"]) == 1
junit = full["junit"][0]
assert junit["executed"] == prior["executedTests"] == 25654
assert not junit["failed"] and not junit["skipped"]
assert junit["originalExecuted"] == 1
for metric in ("lines", "functions", "regions"):
    assert full["totals"][metric]["percent"] >= 70
environment = json.loads(summary.read("after-environment.json"))
assert environment["source"] == environment["productCommandGithubSha"] == recipe["after"]
assert environment["driverCommit"] == prior["driver"]
provider = environment["runtimeProvider"]
assert provider["receipt"]["sourceSha"] == recipe["after"]
assert provider["receipt"]["package"]["version"] == "7.0.2"
assert provider["actualBytes"] == 24101026
assert provider["actualSha256"] == "4f2de678286401759b3fb4475bafe35b8f32b4b3a07d92642bbf37eadc9b34a4"
raw = archive("raw")
assert raw.namelist() == ["cached-static-results.tar.gz"]
tar = tarfile.open(fileobj=io.BytesIO(raw.read(raw.namelist()[0])), mode="r:gz")
files = {member.name: member for member in tar.getmembers() if member.isfile()}
prefix = "cached-static-results/full-after/"
retained = out / "reused-full-after"
retained.mkdir()
inventory = {}
for name, member in files.items():
    if not name.startswith(prefix):
        continue
    relative = pathlib.PurePosixPath(name[len(prefix):])
    assert len(relative.parts) == 1 and relative.name not in ("", ".", "..")
    data = tar.extractfile(member).read()
    (retained / relative.name).write_bytes(data)
    inventory[relative.name] = {"bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()}
assert (retained / "coverage.exit").read_text().strip() == "0"
assert (retained / "threshold.exit").read_text().strip() == "0"
source_summary = json.loads((retained / "source-summary.json").read_bytes())
assert {key: source_summary["data"][0]["totals"][key] for key in full["totals"]} == full["totals"]
junit_path = retained / junit["path"]
assert hashlib.sha256(junit_path.read_bytes()).hexdigest() == junit["sha256"]
cases = ET.parse(junit_path).getroot().findall(".//testcase")
assert len(cases) == 25654
assert not any(c.find("skipped") is not None for c in cases)
assert not any(c.find("failure") is not None or c.find("error") is not None for c in cases)
original = [c for c in cases if c.get("name", "").endswith(recipe["originalTest"])]
assert len(original) == 1 and "vize_atelier_dom" in original[0].get("classname", "")
assert original[0].find("skipped") is None
(out / "full-after-result.json").write_bytes(full_bytes)
(out / "reused-full-after-environment.json").write_bytes(summary.read("after-environment.json"))
receipt = {
    "source": recipe["after"], "sourceRun": prior["run"], "sourceDriver": prior["driver"],
    "sourceRunConclusion": "failure", "fullCoverageCommandExit": 0,
    "boundary": prior["scope"], "artifactPins": prior, "totals": full["totals"],
    "junit": junit, "retainedFiles": inventory,
}
(out / "reused-full-coverage.json").write_text(json.dumps(receipt, indent=2) + "\n")
print(json.dumps({"verifiedOriginalFullCoverage": prior["run"], "source": recipe["after"],
                  "executed": len(cases), "commandExit": 0,
                  "percent": {key: value["percent"] for key, value in full["totals"].items()},
                  "failedOriginalCostNotReused": True}))
