"""Validate the generated workflow without requiring a YAML dependency on runners."""

from pathlib import Path
import re
import unittest


def forbid_runner_in_job_env(source):
    in_jobs = False
    in_job_env = False
    found = False
    for line in source.splitlines():
        if line == "jobs:":
            in_jobs = True
        elif line and not line.startswith(" "):
            in_jobs = False
        if not in_jobs:
            continue
        if line.startswith("    env:"):
            in_job_env = True
            found = True
        elif line.strip() and len(line) - len(line.lstrip()) <= 4:
            in_job_env = False
        if in_job_env:
            assert not re.search(r"\$\{\{\s*runner(?:\s*[.\[]|\s*\}\})", line), (
                "runner context is unavailable in job-level env", line)
    assert found, "the reviewed workflow must have a job-level environment"


class JobEnvironmentContexts(unittest.TestCase):
    def test_generated_job_env_excludes_runner_but_step_artifact_may_use_it(self):
        root = Path(__file__).resolve().parents[5]
        source = (root / ".github/workflows/03-jsx-render-expression-profile.yml").read_text()
        forbid_runner_in_job_env(source)
        self.assertIn("path: ${{ runner.temp }}/jsx-render-expression-profile/", source)
        for expression in ["${{ runner.temp }}", "${{ runner['temp'] }}"]:
            invalid = source.replace("    env:\n", "    env:\n      INVALID_PATH: " + expression + "\n", 1)
            with self.subTest(expression=expression), self.assertRaises(AssertionError):
                forbid_runner_in_job_env(invalid)


if __name__ == "__main__":
    unittest.main()
