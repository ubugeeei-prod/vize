"""ONE fresh original typecheck-errors diagnostic. Scratch driver; no performance claim."""
import hashlib, io, json, os, re, shutil, stat, struct, subprocess, sys, tarfile
from pathlib import Path
import custody as C
import compiler_executables as E
from source_custody import physical_path, source_receipt

SOURCE = "11dcbf5459333a16ed1ea7e113f9755e49d9416c"
TREE = "205a29f3d551ea43fe4509623eb2574eabcdd293"
CASE = "tests/snapshots/check/typecheck-errors.ts"
ACTUAL = "tests/snapshots/check/__snapshots__/typecheck-errors-check.snap.actual"
RECIPE = ["cargo", "build", "--profile", "ci", "-p", "vize", "--features", "legacy"]
HERE = Path(__file__).resolve().parent

def file_receipt(path):
    path = Path(path)
    info = path.lstat()
    assert stat.S_ISREG(info.st_mode) and not path.is_symlink(), "regular image/input required: " + str(path)
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return {"path":str(path),"sha256":digest.hexdigest(),"bytes":info.st_size,"mode":stat.S_IMODE(info.st_mode)}

def installed_inputs(root):
    """All installed package bytes and symlink edges, including Node/Corsa libraries."""
    rows = []
    for directory, names, files in os.walk(root, followlinks=False):
        base = Path(directory)
        names[:] = sorted(name for name in names if name not in [".git", "target"])
        relative = base.relative_to(root)
        inside = "node_modules" in relative.parts
        for name in sorted(names + files):
            path = base / name
            rel = path.relative_to(root)
            if not inside and "node_modules" not in rel.parts:
                continue
            if path.is_symlink():
                resolved = path.resolve(strict=True)
                assert resolved.is_relative_to(root), "external installed package/provider"
                rows.append({"path":str(rel),"type":"link","target":os.readlink(path),"resolved":str(resolved)})
            elif path.is_file():
                row = file_receipt(path)
                row["path"] = str(rel)
                rows.append(row)
    assert any(row["path"].endswith("/node/bin/node") for row in rows), "pnpm Node-only runtime absent"
    assert any(row["path"].endswith("/lib/tsc") for row in rows), "locked Corsa binary absent"
    return sorted(rows, key=lambda row:row["path"])

def archive(command, label, root, commit, paths, destination):
    data = command(label, ["git","archive","--format=tar.gz",commit,"--",*paths], cwd=root, timeout=300)
    C.atomic_bytes(destination, data)
    expected = {}
    for row in C.git(root,"ls-tree","-r","--full-tree","-z",commit).split(b"\0"):
        if not row: continue
        info, name = row.split(b"\t",1); mode, kind, digest = info.decode().split(); name = name.decode()
        selected = paths == ["."] or any(name == prefix or name.startswith(prefix.rstrip("/") + "/") for prefix in paths)
        if selected and kind == "blob": expected[name] = (mode,digest)
    assert expected, "empty tracked archive selection"
    observed = []
    seen = set()
    with tarfile.open(fileobj=io.BytesIO(data),mode="r:gz") as archive_file:
        for member in archive_file.getmembers():
            name = member.name.rstrip("/")
            assert name and not Path(name).is_absolute() and all(part not in ["",".",".."] for part in name.split("/"))
            if member.isdir(): continue
            assert name in expected and name not in seen, "unexpected or duplicate archive member: " + name
            seen.add(name)
            mode, digest = expected[name]
            if mode == "120000":
                assert member.issym(), "archive changed symlink mode"
                body = os.fsencode(member.linkname)
            else:
                assert mode in ["100644","100755"] and member.isfile() and not member.islnk(), "archive changed regular mode"
                assert bool(member.mode & stat.S_IXUSR) == (mode == "100755"), "archive changed executable mode"
                body = archive_file.extractfile(member).read()
            assert C.blob(body) == digest, "archive changed tracked bytes (including export-subst)"
            observed.append({"path":name,"gitMode":mode,"tarMode":member.mode,"blob":digest,"bytes":len(body)})
    assert seen == set(expected), "archive lost tracked bytes (including export-ignore): " + repr(sorted(set(expected)-seen))
    coverage = destination.with_suffix(destination.suffix+".coverage.json")
    C.atomic_json(coverage, sorted(observed,key=lambda row:row["path"]))
    return {"path":str(destination),"sha256":C.sha(data),"bytes":len(data),"paths":paths,"retainedBeforeBuild":True,
            "allSelectedTrackedBlobsVerified":True,"trackedBlobCount":len(expected),
            "coverage":str(coverage),"coverageSha256":C.sha(coverage.read_bytes())}

def retain_cli_candidate(root, out, manifest):
    executable = physical_path(root,"target/ci/vize")
    if not executable.exists() and not executable.is_symlink(): return None
    before = file_receipt(executable) # regular owned file; no admission/ELF header claim
    (out/"binaries").mkdir(exist_ok=True)
    destination = out/"binaries/vize-legacy"
    assert not destination.exists() and not destination.is_symlink(), "refusing overwritten produced-image evidence"
    shutil.copy2(executable,destination)
    C.checkpoint(out,manifest,"cliBefore",before)
    C.checkpoint(out,manifest,"cliRetainedBeforeAdmission",file_receipt(destination))
    return executable

def capture_cli_build(rows, root, out, manifest):
    executable = retain_cli_candidate(root,out,manifest)
    C.checkpoint(out,manifest,"actualCargoMessages",rows)
    assert executable is not None, "Cargo produced no owned expected CLI"
    finished = [row for row in rows if row.get("reason") == "build-finished"]
    assert len(finished) == 1 and finished[0]["success"] is True
    bins = [row for row in rows if row.get("reason") == "compiler-artifact" and row.get("executable")]
    C.checkpoint(out,manifest,"actualCargoArtifactCandidates",bins)
    assert len(bins) == 1
    artifact = bins[0]
    C.checkpoint(out,manifest,"actualCargoArtifact",artifact)
    assert Path(artifact["executable"]).resolve() == executable
    assert Path(artifact["manifest_path"]).resolve() == root/"crates/vize/Cargo.toml"
    assert artifact["target"]["name"] == "vize" and artifact["target"]["kind"] == ["bin"]
    assert artifact["features"] == ["default","glyph","legacy","maestro"] and artifact["fresh"] is False
    assert artifact["profile"] == {"opt_level":"0","debuginfo":0,"debug_assertions":True,"overflow_checks":True,"test":False}
    with executable.open("rb") as stream: header = stream.read(20)
    assert header[:6] == b"\x7fELF\x02\x01" and struct.unpack("<H",header[18:20])[0] == 62
    assert manifest["cliBefore"]["mode"] == 0o755
    C.checkpoint(out,manifest,"cliAdmitted",True)
    return executable

def finish(root, driver_root, out, manifest, failure):
    errors = list(manifest.get("custodyAfter", {}).get("errors", []))
    after = {"campaignFailure":None if failure is None else {"type":type(failure).__name__,"message":str(failure)},
             "errors":errors,"source":None,"driver":None,"state":"partial"}
    if "cliBefore" not in manifest and (root/"target/ci/vize").exists():
        try:
            retain_cli_candidate(root,out,manifest)
            manifest["producedImageRecoveredOnlyInFinally"] = True
        except BaseException as error:
            errors.append({"scope":"unadmitted-produced-cli","message":str(error)})
    for role, directory, commit in [("source",root,SOURCE),("driver",driver_root,manifest["driver"])]:
        try:
            if role == "source":
                overlays = {CASE:(HERE/"typecheck-errors.observer.ts.txt").read_bytes()} if manifest.get("observerInstalled") else {}
                row = source_receipt(directory, commit, overlays=overlays)
                original = manifest.get("sourceBefore")
                if original:
                    assert row["canonicalSha256"] == original["canonicalSha256"]
            else:
                row = C.tracked_receipt(directory, commit, sparse=True)
                assert row == manifest["driverBefore"]
            after[role] = row
        except BaseException as error:
            errors.append({"scope":role,"type":type(error).__name__,"message":str(error)})
    try:
        current = C.config_files(root)
        after["configurations"] = current
        if "configurationsBefore" in manifest:
            assert current == manifest["configurationsBefore"], "effective Cargo config changed"
    except BaseException as error:
        errors.append({"scope":"configuration","message":str(error)})
    if "installedInputsBefore" in manifest:
        try:
            current = installed_inputs(root)
            C.atomic_json(out/"installed-inputs-after.json", current)
            assert current == json.loads((out/"installed-inputs-before.json").read_text()), "installed runtime/package bytes changed"
            after["installedInputsAfterSha256"] = C.sha((out/"installed-inputs-after.json").read_bytes())
        except BaseException as error:
            errors.append({"scope":"installed-packages","message":str(error)})
    if "cliBefore" in manifest:
        try:
            current = file_receipt(root/"target/ci/vize")
            retained = file_receipt(out/"binaries/vize-legacy")
            assert current == manifest["cliBefore"]
            assert retained["sha256"] == current["sha256"] and retained["mode"] == current["mode"] == 0o755
            after["cli"] = current
            after["retainedCli"] = retained
        except BaseException as error:
            errors.append({"scope":"executed-cli","message":str(error)})
    if "buildReceiptBefore" in manifest:
        try:
            assert file_receipt(root/"target/ci/vize.differential-build.json") == manifest["buildReceiptBefore"]
        except BaseException as error:
            errors.append({"scope":"original-build-receipt","message":str(error)})
    for name, before in manifest.get("buildImagesBefore", {}).items():
        try:
            assert file_receipt(before["path"]) == before, "changed build-tool image"
        except BaseException as error:
            errors.append({"scope":"build-image","name":name,"message":str(error)})
    if (root/ACTUAL).exists():
        try:
            C.atomic_bytes(out/"typecheck-errors-check.full.actual", (root/ACTUAL).read_bytes())
            after["fullActual"] = file_receipt(out/"typecheck-errors-check.full.actual")
        except BaseException as error:
            errors.append({"scope":"full-actual","message":str(error)})
    if manifest.get("testStarted"):
        try:
            process = json.loads((out/"cli-process/process.json").read_text())
            terminal = json.loads((out/"cli-process/terminal.json").read_text())
            assert process["cliSha256"] == manifest["cliBefore"]["sha256"]
            assert process["node"] == manifest["actualFunctionalRuntime"]["node"]
            assert process["corsaSha256"] == manifest["buildImagesBefore"]["corsa"]["sha256"]
            assert process["source"] == SOURCE
            assert terminal["status"] in [0, 1] and terminal["signal"] is None and not terminal.get("error")
            assert file_receipt(out/"cli-process/stdout.utf8")["sha256"] == terminal["stdoutSha256"]
            assert file_receipt(out/"cli-process/stderr.utf8")["sha256"] == terminal["stderrSha256"]
            after["originalCliProcess"] = {"process":process,"terminal":terminal}
            assert "fullActual" in after, "complete observer actual missing"
        except BaseException as error:
            errors.append({"scope":"original-cli-capture","message":str(error)})
    try:
        after["compilerExecutables"] = E.after(root,out,manifest,
            lambda label,argv,cwd=None,timeout=30:C.recorded(out/"raw",label,argv,cwd=cwd,timeout=timeout))
    except BaseException as error:
        errors.append({"scope":"compiler-executables","message":str(error)})
    statuses = []
    for path in sorted((out/"raw").glob("*.status.json")):
        row = json.loads(path.read_text())
        statuses.append({"path":str(path),"receipt":row})
        if row["state"] in ["starting","started"]:
            errors.append({"scope":"interrupted-command","path":str(path),"state":row["state"]})
    after["commands"] = statuses
    after["state"] = "refused" if errors else ("partial" if failure is not None else "complete")
    C.atomic_json(out/"custody-after.json", after)
    manifest["custodyAfter"] = after
    C.atomic_json(out/"manifest.json", manifest)
    assert not errors, "finally custody refused: " + json.dumps(errors)

def main():
    root, out = [Path(value).resolve() for value in sys.argv[1:3]]
    driver_root = Path(C.git(HERE,"rev-parse","--show-toplevel").decode().strip()).resolve()
    driver = os.environ["GITHUB_WORKFLOW_SHA"]
    assert driver == os.environ["EXPECTED_DRIVER_SHA"] == os.environ["GITHUB_SHA"]
    assert os.environ["BASE_SHA"] == SOURCE and os.environ["TWINS"] == "false"
    assert os.environ["RUNNER_OS"] == "Linux" and os.environ["RUNNER_ARCH"] == "X64"
    assert os.environ["RUNNER_NAME"].startswith("blacksmith-16vcpu-ubuntu-2404-")
    assert not out.exists() and not out.is_symlink()
    out.mkdir(); (out/"raw").mkdir()
    manifest = {"schema":"vize.original-typecheck-errors.functional-capture","version":1,
                "driver":driver,"source":SOURCE,"tree":TREE,"scope":"One first fresh source-bound functional diagnostic. Original hash guard stays red; no timing, performance, counter or broad qualification claim.",
                "rustSelection":"1.100.0 from frozen rust-toolchain.toml; setup stable1.100.1 was not Cargo selection",
                "originalVueElfSha256":"672b7334d7b5a80f194889dd2de687e1cbe031082ba21d96865aef2d3642603e",
                "excludedDefaultCliArtifact":{"id":15921075679,"reason":"default features; original Vue requires legacy"},
                "custodyAfter":{"state":"not-reached"}}
    C.atomic_json(out/"manifest.json",manifest)
    def command(label, argv, cwd=None, env=None, timeout=120):
        return C.recorded(out/"raw",label,argv,cwd,env,timeout)
    def campaign():
        manifest["driverBefore"] = C.tracked_receipt(driver_root,driver,sparse=True)
        C.checkpoint(out,manifest,"sourceBefore",source_receipt(root,SOURCE))
        assert manifest["sourceBefore"]["tree"] == TREE
        assert not (root/"target").exists(), "refusing reused Cargo target"
        assert not (root/ACTUAL).exists(), "refusing stale actual packet"
        assert os.environ.get("UPDATE_SNAPSHOTS") is None
        for key in ["VIZE_BIN","CORSA_BIN","RUSTFLAGS","RUSTDOCFLAGS","RUSTC","RUSTC_WRAPPER","RUSTC_WORKSPACE_WRAPPER","CARGO_TARGET_DIR","CARGO_ENCODED_RUSTFLAGS"]:
            assert not os.environ.get(key), "unreviewed provider/compiler override: " + key
        assert not any(key.startswith(("CARGO_PROFILE_","CARGO_BUILD_","CARGO_TARGET_")) and value for key,value in os.environ.items())
        C.checkpoint(out,manifest,"configurationsBefore",C.config_files(root))
        wild = Path(os.environ["RUNNER_TEMP"])/"wild-install/wild"
        clang = Path(shutil.which("clang")).resolve(strict=True)
        cargo_home = Path(os.environ.get("CARGO_HOME",str(Path.home()/".cargo")))
        config = (cargo_home/"config.toml").read_text()
        section = re.search(r"\[target\.x86_64-unknown-linux-gnu\]\n([\s\S]*?)(?=\n\[|$)",config)
        assert section and re.search(r'^linker = "clang"$',section[1],re.M)
        assert '"-Clink-arg=--ld-path=' + str(wild) + '"' in section[1], "Cargo did not select the owned Wild linker"
        C.checkpoint(out,manifest,"buildImagesBefore",{"wild":file_receipt(wild),"clang":file_receipt(clang)})
        command("actual-wild",[str(wild),"--version"],cwd=root)
        command("actual-clang",[str(clang),"--version"],cwd=root)
        C.checkpoint(out,manifest,"sourceArchive",archive(command,"source-before-build-archive",root,SOURCE,["."],out/"source-before-build.tar.gz"))
        C.checkpoint(out,manifest,"driverArchive",archive(command,"driver-before-build-archive",driver_root,driver,["tools/ci/diagnostics/typecheck-errors",".github/workflows/shipped-profile-measure.yml"],out/"driver-before-build.tar.gz"))
        command("locked-original-js-install",["vp","install","--frozen-lockfile","--prefer-offline"],cwd=root,timeout=600)
        source_receipt(root,SOURCE)
        E.before(root,out,manifest,command)
        rust = command("actual-rustc",["rustc","-vV"],cwd=root).decode()
        cargo = command("actual-cargo",["cargo","-vV"],cwd=root).decode()
        active = command("actual-toolchain",["rustup","show","active-toolchain"],cwd=root).decode()
        assert "release: 1.100.0\n" in rust and cargo.startswith("cargo 1.100.0 ")
        assert active.startswith("1.100.0-") and "rust-toolchain.toml" in active
        C.checkpoint(out,manifest,"actualBuildRuntime",{"rustc":rust,"cargo":cargo,"activeToolchain":active,
            "environment":{key:value for key,value in os.environ.items() if key.startswith(("CARGO_","RUST","RAYON","NODE_OPTIONS"))}})
        runtime = json.loads(command("actual-node",["vp","exec","node","--input-type=module","-e",
            'import fs from "node:fs"; console.log(JSON.stringify({node:process.execPath,version:process.version,arch:process.arch,platform:process.platform,corsa:JSON.parse(fs.readFileSync("node_modules/@typescript/typescript-linux-x64/package.json")).version,vue:JSON.parse(fs.readFileSync("tests/node_modules/vue/package.json")).version}));'],cwd=root))
        assert runtime["version"] == "v24.14.0" and runtime["corsa"] == "7.0.2" and runtime["vue"] == "3.6.0-beta.10"
        assert Path(runtime["node"]).resolve().is_relative_to(root/"node_modules")
        C.checkpoint(out,manifest,"actualFunctionalRuntime",runtime)
        images = dict(manifest["buildImagesBefore"])
        images.update(node=file_receipt(Path(runtime["node"]).resolve()),
                      corsa=file_receipt((root/"node_modules/@typescript/typescript-linux-x64/lib/tsc").resolve()))
        C.checkpoint(out,manifest,"buildImagesBefore",images)
        inputs = installed_inputs(root); C.atomic_json(out/"installed-inputs-before.json",inputs)
        C.checkpoint(out,manifest,"installedInputsBefore",{"sha256":C.sha((out/"installed-inputs-before.json").read_bytes()),"filesAndLinks":len(inputs)})
        assert not (root/"target").exists()
        argv = RECIPE + ["--message-format=json"]
        C.checkpoint(out,manifest,"activeBuild",{"source":SOURCE,"tree":TREE,"argv":argv,"targetStartedEmpty":True})
        rows = [json.loads(line) for line in command("single-original-legacy-build",argv,cwd=root,timeout=1800).splitlines()]
        executable = capture_cli_build(rows,root,out,manifest)
        command("original-legacy-build-receipt",["vp","exec","node","tests/differential/build-receipt.ts","--legacy"],cwd=root)
        C.atomic_bytes(out/"vize.differential-build.json",(root/"target/ci/vize.differential-build.json").read_bytes())
        receipt = json.loads((out/"vize.differential-build.json").read_text())
        assert receipt["sourceRevision"] == SOURCE and receipt["recipe"] == " ".join(RECIPE)
        assert receipt["binarySha256"] == manifest["cliBefore"]["sha256"]
        C.checkpoint(out,manifest,"buildReceiptBefore",file_receipt(root/"target/ci/vize.differential-build.json"))
        (root/CASE).write_bytes((HERE/"typecheck-errors.observer.ts.txt").read_bytes())
        C.checkpoint(out,manifest,"observerInstalled",True)
        source_receipt(root,SOURCE,overlays={CASE:(HERE/"typecheck-errors.observer.ts.txt").read_bytes()})
        assert installed_inputs(root) == inputs, "runtime/package bytes changed before original test"
        assert C.config_files(root) == manifest["configurationsBefore"]
        env = dict(os.environ)
        for key in list(env):
            if key.startswith("NODE_TEST_") or key in ["NODE_CHANNEL_FD","NODE_UNIQUE_ID","NODE_V8_COVERAGE"]: del env[key]
        env.update(VIZE_CAPTURE_OUT=str(out),VIZE_CAPTURE_ROOT=str(root),VIZE_TEST_REQUIRE_TSGO="1",
                   VIZE_TEST_BIN=str(executable),VIZE_LSP_BIN=str(executable),
                   VIZE_LSP_REQUIRE_SOURCE_BUILD="1",VIZE_LSP_BUILD_RECIPE=" ".join(RECIPE))
        C.checkpoint(out,manifest,"testStarted",True)
        command("single-original-typecheck-errors",
                [runtime["node"],"--import",str(HERE/"capture-spawn.mjs"),"--test","--test-concurrency=1","snapshots/check/typecheck-errors.ts"],
                cwd=root/"tests",env=env,timeout=180)
        raise AssertionError("Original test returned zero; retain as unexpected outcome, never treat as a waiver")
    C.guarded(campaign,lambda failure:finish(root,driver_root,out,manifest,failure))

if __name__ == "__main__":
    if sys.argv[1:2] == ["--finally"]:
        root, out = [Path(value).resolve() for value in sys.argv[2:4]]
        if not out.exists(): out.mkdir()
        (out/"raw").mkdir(exist_ok=True)
        driver_root = Path(C.git(HERE,"rev-parse","--show-toplevel").decode().strip()).resolve()
        if (out/"manifest.json").exists():
            manifest = json.loads((out/"manifest.json").read_text())
        else:
            manifest = {"driver":os.environ["GITHUB_WORKFLOW_SHA"],"source":SOURCE,"custodyAfter":{"state":"not-reached"}}
        if (out/"custody-after.json").exists():
            C.atomic_bytes(out/"controller-custody-after.json",(out/"custody-after.json").read_bytes())
        finish(root,driver_root,out,manifest,RuntimeError("Independent final read; original diagnostic result is retained and never waived"))
    else:
        main()
