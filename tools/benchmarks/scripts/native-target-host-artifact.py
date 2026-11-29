"""Reuse one frozen native producer; observer revisions never replace product authority."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
import zipfile


def digest(path):
    value = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            value.update(block)
    return value.hexdigest()


def validate_producer(policy, run, artifact, job):
    assert run["id"] == policy["runId"] and run["run_attempt"] == policy["runAttempt"]
    assert run["head_sha"] == policy["productAnchor"]
    assert run["path"] == policy["workflowPath"] and run["event"] == "workflow_dispatch"
    assert run["status"] == "completed" and run["conclusion"] == "failure"
    assert run["repository"]["full_name"] == policy["repository"]
    assert artifact["id"] == policy["artifact"] and not artifact["expired"]
    assert artifact["size_in_bytes"] == policy["zipBytes"]
    assert artifact["digest"] == "sha256:" + policy["zipSHA256"]
    assert artifact["workflow_run"]["id"] == policy["runId"]
    assert artifact["workflow_run"]["head_sha"] == policy["productAnchor"]
    assert job["id"] == policy["jobId"] and job["run_id"] == policy["runId"]
    steps = {step["name"]: step for step in job["steps"]}
    for name in ["Test the dependency union, shared walks, cycles and freshness",
                 "Test measurement controls",
                 "Test shared native dependency path normalization",
                 "Test complete owned and shared target packets",
                 "Test default Vite host measurement controls",
                 "Test config membership against the previous normalization",
                 "Compare exact source images across threads and chunk sizes"]:
        assert steps[name]["status"] == "completed" and steps[name]["conclusion"] == "success"
    assert steps["Compare default Vite cold builds and watcher-driven client and SSR edits"]["conclusion"] == "failure"


def extract_verified(archive, output, policy):
    assert Path(archive).stat().st_size == policy["zipBytes"]
    assert digest(archive) == policy["zipSHA256"]
    output = Path(output)
    with zipfile.ZipFile(archive) as source:
        assert source.testzip() is None, "every original member must retain its CRC"
        for member, name, expected in [
            ("report.json", "report.json", policy["reportSHA256"]),
            ("default-vite-host/cargo-features.json", "producer-cargo-features.json", policy["featuresSHA256"]),
            ("default-vite-host/consumer/package-lock.json", "producer-package-lock.json", policy["packageLockSHA256"]),
        ]:
            data = source.read(member)
            assert hashlib.sha256(data).hexdigest() == expected
            (output / name).write_bytes(data)
        report = json.loads((output / "report.json").read_text())
        assert report["status"] == "measured" and len(report["samples"]) == 567 and len(report["vue"]) == 21
        assert report["recipe"]["features"] == "napi,legacy" and report["recipe"]["profile"] == "ci-opt"
        images = {}
        for role in ["base", "head", "aa"]:
            expected = policy["images"][role]
            actual = report["sources"][role]
            for field, key in [("sha", "source"), ("tree", "tree"), ("token", "token"), ("imageSha256", "sha256")]:
                assert actual[field] == expected[key]
            assert actual["cargoArgs"] == ["build", "--locked", "--profile", "ci-opt", "-p", "vize_vitrine", "--features", "napi,legacy"]
            member = expected["member"]
            assert member in ["base.node", "head.node"]
            destination = output / member
            if not destination.exists():
                with source.open(member) as src, destination.open("wb") as dst:
                    shutil.copyfileobj(src, dst, 1024 * 1024)
            assert digest(destination) == expected["sha256"]
            images[role] = str(destination.resolve())
        assert images["base"] == images["aa"]
    return images


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def main():
    policy_path = Path(__file__).with_name("native-target-host-replay.json")
    policy = json.loads(policy_path.read_text())
    assert sys.platform == "linux" and os.environ["NATIVE_TARGET_REPLAY_RUN"] == str(policy["runId"])
    assert os.environ["IMPORTED_PROPS_BASE_SHA"] == policy["images"]["base"]["source"]
    assert os.environ["GITHUB_EVENT_NAME"] == "workflow_dispatch"
    root = Path(__file__).resolve().parents[3]
    git = lambda *args: subprocess.check_output(["git", *args], cwd=root, text=True).strip()
    observer = git("rev-parse", "HEAD")
    assert observer == os.environ["GITHUB_SHA"]
    assert not git("status", "--porcelain", "--untracked-files=no")
    changed = git("diff", "--name-only", policy["productAnchor"], "HEAD").splitlines()
    assert changed and set(changed) <= set(policy["allowedObserverFiles"])
    authority = {"sha": observer, "tree": git("rev-parse", "HEAD^{tree}"),
                 "productAnchor": policy["productAnchor"], "changedFiles": changed,
                 "fileSHA256": {name: digest(root / name) for name in changed}}
    token = os.environ["GH_TOKEN"]
    base = "https://api.github.com/repos/" + policy["repository"] + "/actions/"
    headers = {"Authorization": "Bearer " + token, "Accept": "application/vnd.github+json",
               "X-GitHub-Api-Version": "2022-11-28"}
    def api(suffix):
        with urllib.request.urlopen(urllib.request.Request(base + suffix, headers=headers), timeout=60) as response:
            return json.load(response)
    run = api("runs/" + str(policy["runId"]))
    artifact = api("artifacts/" + str(policy["artifact"]))
    job = api("jobs/" + str(policy["jobId"]))
    validate_producer(policy, run, artifact, job)
    output = Path(sys.argv[1]).resolve()
    assert not output.exists(), "a replay needs a fresh host directory"
    output.mkdir(parents=True)
    for name, data in [("producer-run", run), ("producer-artifact", artifact), ("producer-job", job)]:
        (output / (name + ".json")).write_text(json.dumps(data, indent=2) + "\n")
    request = urllib.request.Request(base + "artifacts/" + str(policy["artifact"]) + "/zip", headers=headers)
    try:
        urllib.request.build_opener(NoRedirect).open(request, timeout=60)
        raise AssertionError("the authenticated artifact redirect is required")
    except urllib.error.HTTPError as response:
        assert response.code == 302
        location = response.headers["Location"]
    archive = output / "producer-original.zip"
    # Start a separate request: the GitHub credential must never follow the signed storage URL.
    with urllib.request.urlopen(location, timeout=180) as src, archive.open("wb") as dst:
        shutil.copyfileobj(src, dst, 1024 * 1024)
    images = extract_verified(archive, output, policy)
    receipt = {"schema": "vize.nativeTargetReplayAuthority.v1", "policySHA256": digest(policy_path),
               "observer": authority, "producerRun": policy["runId"], "artifact": policy["artifact"],
               "zipSHA256": digest(archive), "allOriginalCRCs": True, "images": images,
               "reportSHA256": digest(output / "report.json"),
               "packageLockSHA256": digest(output / "producer-package-lock.json"),
               "featuresSHA256": digest(output / "producer-cargo-features.json")}
    (output / "replay-authority.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(json.dumps({"observer": observer, "product": policy["productAnchor"],
                      "artifact": policy["artifact"], "roles": list(images), "rebuilds": 0}))


if __name__ == "__main__":
    main()
