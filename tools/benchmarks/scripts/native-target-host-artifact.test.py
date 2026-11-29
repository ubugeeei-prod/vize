"""Fail-closed custody controls; no native build, benchmark or image extraction."""
import copy
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

spec = importlib.util.spec_from_file_location("host_artifact", Path(__file__).with_name("native-target-host-artifact.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
POLICY = json.loads(Path(__file__).with_name("native-target-host-replay.json").read_text())


def metadata():
    run = {"id": POLICY["runId"], "run_attempt": 1, "head_sha": POLICY["productAnchor"],
           "path": POLICY["workflowPath"], "event": "workflow_dispatch", "status": "completed",
           "conclusion": "failure", "repository": {"full_name": POLICY["repository"]}}
    artifact = {"id": POLICY["artifact"], "expired": False, "size_in_bytes": POLICY["zipBytes"],
                "digest": "sha256:" + POLICY["zipSHA256"],
                "workflow_run": {"id": POLICY["runId"], "head_sha": POLICY["productAnchor"]}}
    names = ["Test the dependency union, shared walks, cycles and freshness",
             "Test measurement controls", "Test shared native dependency path normalization",
             "Test complete owned and shared target packets", "Test default Vite host measurement controls",
             "Test config membership against the previous normalization",
             "Compare exact source images across threads and chunk sizes",
             "Compare default Vite cold builds and watcher-driven client and SSR edits"]
    job = {"id": POLICY["jobId"], "run_id": POLICY["runId"], "steps": [
        {"name": name, "status": "completed", "conclusion": "failure" if index == len(names) - 1 else "success"}
        for index, name in enumerate(names)]}
    return run, artifact, job


class Custody(unittest.TestCase):
    def test_exact_failed_host_but_complete_native_producer_is_required(self):
        module.validate_producer(POLICY, *metadata())
        for index, field, wrong in [
            (0, "head_sha", "0" * 40), (0, "run_attempt", 2), (0, "path", "other.yml"),
            (0, "event", "pull_request"), (0, "status", "in_progress"),
            (1, "id", 1), (1, "expired", True), (1, "size_in_bytes", 1),
            (1, "digest", "sha256:" + "0" * 64), (2, "run_id", 1),
        ]:
            values = copy.deepcopy(metadata())
            values[index][field] = wrong
            with self.assertRaises(AssertionError):
                module.validate_producer(POLICY, *values)
        for index, _ in enumerate(metadata()[2]["steps"][:-1]):
            values = metadata()
            values[2]["steps"][index]["conclusion"] = "failure"
            with self.assertRaises(AssertionError):
                module.validate_producer(POLICY, *values)

    def test_wrong_archive_stops_before_any_extraction(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            archive = root / "bad.zip"
            archive.write_bytes(b"untrusted bytes")
            output = root / "output"
            output.mkdir()
            policy = {**POLICY, "zipBytes": archive.stat().st_size}
            with self.assertRaises(AssertionError):
                module.extract_verified(archive, output, policy)
            self.assertEqual(list(output.iterdir()), [])


if __name__ == "__main__":
    unittest.main()
