"""FIRST actual native904 functional capture on actual CI merge; no performance scope."""
import json, os, re, shutil, struct, sys
from pathlib import Path
import custody as C
import compiler_executables as E
from source_custody import physical_path, source_receipt
from runtime_custody import file_receipt, installed_inputs, archive

SOURCE = "6449a22091f46b6dea6b5faad3c31d87625d657e"
TREE = "bff41a2084babda0a6974f44c54bad7564336d41"
HERE = Path(__file__).resolve().parent
BUILD = ["cargo","build","--locked","--profile","ci","-p","vize_patina","--example","lint_history_observer","--message-format=json-render-diagnostics"]

def retain_prebuild(out, manifest):
    executable = physical_path(out,"target/ci/examples/lint_history_observer")
    if not executable.exists() and not executable.is_symlink(): return None
    receipt = file_receipt(executable)
    (out/"binaries").mkdir(exist_ok=True)
    destination = out/"binaries/prebuilt-observer"
    assert not destination.exists() and not destination.is_symlink()
    shutil.copy2(executable,destination)
    C.checkpoint(out,manifest,"prebuiltBefore",receipt)
    C.checkpoint(out,manifest,"prebuiltRetainedBeforeAdmission",file_receipt(destination))
    return executable

def capture_prebuild(rows, root, out, manifest):
    executable = retain_prebuild(out,manifest)
    C.checkpoint(out,manifest,"prebuildCargoMessages",rows)
    assert executable is not None
    selected = [row for row in rows if row.get("reason")=="compiler-artifact" and row.get("target",{}).get("name")=="lint_history_observer" and row.get("executable")]
    C.checkpoint(out,manifest,"prebuildArtifactCandidates",selected)
    assert len(selected)==1
    artifact=selected[0];C.checkpoint(out,manifest,"prebuildArtifact",artifact)
    assert [row["success"] for row in rows if row.get("reason")=="build-finished"]==[True]
    assert Path(artifact["executable"]).resolve()==executable
    assert Path(artifact["manifest_path"]).resolve()==root/"crates/vize_patina/Cargo.toml"
    assert Path(artifact["target"]["src_path"]).resolve()==root/"crates/vize_patina/examples/lint_history_observer/main.rs"
    assert artifact["target"]["kind"]==["example"] and artifact["features"]==[] and artifact["fresh"] is False
    assert artifact["profile"]=={"opt_level":"0","debuginfo":0,"debug_assertions":True,"overflow_checks":True,"test":False}
    with executable.open("rb") as stream:header=stream.read(20)
    assert header[:6]==b"\x7fELF\x02\x01" and struct.unpack("<H",header[18:20])[0]==62
    assert manifest["prebuiltBefore"]["mode"]==0o755
    C.checkpoint(out,manifest,"prebuiltAdmitted",True)
    return executable

def process_packet_custody(out):
    plan=json.loads((out/"planned-wires.json").read_text())
    raw=(out/"original-processes.jsonl").read_bytes()
    assert raw.endswith(b"\n"),"partial final JSONL record"
    events=[json.loads(line) for line in raw.splitlines()]
    started=[row for row in events if row["kind"]=="original-fixture" and row["state"]=="started"]
    returned=[row for row in events if row["kind"]=="original-fixture" and row["state"]=="returned"]
    assert len(started)==len(returned)==3616,"all904×2legacy+904×2native processes are required"
    counts={"native":0,"legacy":0}
    for index,(before,after) in enumerate(zip(started,returned)):
        fixture=plan[index//4];lane="legacy" if index%4<2 else "native"
        assert before["id"]==fixture["id"] and before["fixtureIndex"]==index//4
        assert before["lane"]==after["lane"]==lane and before["attempt"]==after["attempt"]==index%2+1
        assert before["serial"]==after["serial"] and before["source"]==after["source"]==SOURCE
        assert before["inputBase64"]==fixture["inputBase64"] and before["inputSha256"]==fixture["inputSha256"]
        import base64
        assert C.sha(base64.b64decode(after["stdoutBase64"],validate=True))==after["stdoutSha256"]
        assert C.sha(base64.b64decode(after["stderrBase64"],validate=True))==after["stderrSha256"]
        counts[lane]+=1
    assert counts=={"native":1808,"legacy":1808}
    return {"planCases":len(plan),"returns":counts,"jsonlSha256":C.sha(raw),
            "scope":"Coverage/raw custody only. Original test predicates decide outcomes; refusal875/handled29 is not904handled."}

def finish(root, driver_root, out, manifest, failure):
    errors=list(manifest.get("custodyAfter",{}).get("errors",[]))
    after={"campaignFailure":None if failure is None else {"type":type(failure).__name__,"message":str(failure)},"errors":errors}
    expected=out/"target/ci/examples/lint_history_observer"
    if "prebuiltBefore" not in manifest and expected.exists():
        try:retain_prebuild(out,manifest);manifest["prebuiltRecoveredOnlyInFinally"]=True
        except BaseException as error:errors.append({"scope":"unadmitted-produced-image","message":str(error)})
    for role,directory,commit in [("source",root,SOURCE),("driver",driver_root,manifest["driver"])]:
        try:
            current=source_receipt(directory,commit) if role=="source" else C.tracked_receipt(directory,commit,sparse=True)
            before=manifest[role+"Before"]
            if role=="source":
                assert current["canonicalSha256"]==before["canonicalSha256"] and current["observedSha256"]==before["observedSha256"],"source bytes or mode changed"
            else:assert current==before,"driver bytes or mode changed"
            after[role]=current
        except BaseException as error:errors.append({"scope":role,"message":str(error)})
    if "installedInputsBefore" in manifest:
        try:
            current=installed_inputs(root);C.atomic_json(out/"installed-inputs-after.json",current)
            assert current==json.loads((out/"installed-inputs-before.json").read_text())
            after["installedInputsAfterSha256"]=C.sha((out/"installed-inputs-after.json").read_bytes())
        except BaseException as error:errors.append({"scope":"installed-packages","message":str(error)})
    try:
        current=C.config_files(root);after["configurations"]=current
        assert current==manifest["configurationsBefore"]
    except BaseException as error:errors.append({"scope":"Cargo-config","message":str(error)})
    for name,before in manifest.get("imagesBefore",{}).items():
        try:assert file_receipt(before["path"])==before
        except BaseException as error:errors.append({"scope":"image","name":name,"message":str(error)})
    if "prebuiltBefore" in manifest:
        try:
            current=file_receipt(expected);retained=file_receipt(out/"binaries/prebuilt-observer")
            assert current==manifest["prebuiltBefore"]
            assert current["sha256"]==retained["sha256"] and current["mode"]==retained["mode"]==0o755
            after["prebuiltImage"]=current
        except BaseException as error:errors.append({"scope":"prebuilt-image","message":str(error)})
    if manifest.get("testStarted"):
        try:
            image=json.loads((out/"executed-image-before.json").read_text())
            current=file_receipt(out/"original-evidence/lint_history_observer")
            retained=file_receipt(out/"binaries/executed-observer")
            assert current==image and current["sha256"]==retained["sha256"]==manifest["prebuiltBefore"]["sha256"]
            assert current["mode"]==retained["mode"]==0o755
            after["actualExecutedImage"]=current
            after["processPackets"]=process_packet_custody(out)
            receipt=json.loads((out/"original-evidence/build-receipt.json").read_text())
            assert receipt["source"]["sourceRevision"]==SOURCE and receipt["source"]["sourceTree"]==TREE
            assert receipt["command"]==BUILD and receipt["profileName"]=="ci" and receipt["offline"] is False
            assert receipt["artifact"]["sha256"]==current["sha256"] and receipt["artifact"]["features"]==[]
            after["originalBuildReceipt"]=file_receipt(out/"original-evidence/build-receipt.json")
        except BaseException as error:errors.append({"scope":"original-native-capture","message":str(error)})
        bundle=[]
        for name in ["manifest.json","result.json","acceptance.json"]:
            path=root/"target/differential/bundle/T1/linter/api"/name
            if path.exists():
                try:
                    original=file_receipt(physical_path(root,"target/differential/bundle/T1/linter/api/"+name))
                    destination=out/"source-generated-bundle"/name;destination.parent.mkdir(exist_ok=True)
                    if destination.exists():assert destination.read_bytes()==path.read_bytes(),"generated bundle changed"
                    else:C.atomic_bytes(destination,path.read_bytes())
                    bundle.append({"original":original,"retained":file_receipt(destination)})
                except BaseException as error:errors.append({"scope":"original-bundle","file":name,"message":str(error)})
        after["originalGeneratedBundle"]=bundle
        if failure is None and len(bundle)!=3:errors.append({"scope":"original-bundle","message":"successful original omitted bundle files"})
    try:
        after["compilerExecutables"] = E.after(root,out,manifest,
            lambda label,argv,cwd=None,timeout=30:C.recorded(out/"raw",label,argv,cwd=cwd,timeout=timeout))
    except BaseException as error:
        errors.append({"scope":"compiler-executables","message":str(error)})
    statuses=[]
    for path in sorted((out/"raw").glob("*.status.json")):
        row=json.loads(path.read_text());statuses.append({"path":str(path),"receipt":row})
        if row["state"] in ["starting","started"]:errors.append({"scope":"interrupted-command","path":str(path)})
    after["commands"]=statuses
    after["state"]="refused" if errors else ("partial" if failure is not None else "complete")
    C.atomic_json(out/"custody-after.json",after);manifest["custodyAfter"]=after
    C.atomic_json(out/"manifest.json",manifest)
    assert not errors,"finally custody refused: "+json.dumps(errors)

def main():
    root,out=[Path(value).resolve() for value in sys.argv[1:3]]
    driver_root=Path(C.git(HERE,"rev-parse","--show-toplevel").decode().strip()).resolve()
    driver=os.environ["GITHUB_WORKFLOW_SHA"]
    assert driver==os.environ["EXPECTED_DRIVER_SHA"]==os.environ["GITHUB_SHA"]
    assert os.environ["BASE_SHA"]==SOURCE and os.environ["TWINS"]=="false"
    assert os.environ["RUNNER_OS"]=="Linux" and os.environ["RUNNER_ARCH"]=="X64"
    assert not out.exists() and not out.is_symlink();out.mkdir();(out/"raw").mkdir()
    manifest={"schema":"vize.first-native904.functional-custody","version":1,"source":SOURCE,"tree":TREE,"driver":driver,
              "scope":"ONE unchanged original904pack:1808native+1808legacy fixture processes plus original probes. No CLI substitution/performance/coldbuild/904handled claim.",
              "extraBuildDisclosure":"One streamed fresh exactexample prebuild for durable partials/ELF beforeimage; unchanged original test rebuilds same command from disclosed warm Cargo cache.",
              "custodyAfter":{"state":"not-reached"}}
    C.atomic_json(out/"manifest.json",manifest)
    def command(label,argv,cwd=None,env=None,timeout=120):return C.recorded(out/"raw",label,argv,cwd,env,timeout)
    def campaign():
        C.checkpoint(out,manifest,"driverBefore",C.tracked_receipt(driver_root,driver,sparse=True))
        C.checkpoint(out,manifest,"sourceBefore",source_receipt(root,SOURCE));assert manifest["sourceBefore"]["tree"]==TREE
        assert not (out/"target").exists() and not (root/"target").exists()
        for key in ["RUSTFLAGS","RUSTDOCFLAGS","RUSTC","RUSTC_WRAPPER","RUSTC_WORKSPACE_WRAPPER","CARGO_TARGET_DIR","CARGO_ENCODED_RUSTFLAGS"]:
            assert not os.environ.get(key),"unreviewed compiler override: "+key
        assert not any(key.startswith(("CARGO_PROFILE_","CARGO_BUILD_","CARGO_TARGET_")) and value for key,value in os.environ.items())
        C.checkpoint(out,manifest,"configurationsBefore",C.config_files(root))
        C.checkpoint(out,manifest,"sourceArchive",archive(command,"source-before-build-archive",root,SOURCE,["."],out/"source-before-build.tar.gz"))
        C.checkpoint(out,manifest,"driverArchive",archive(command,"driver-before-build-archive",driver_root,driver,["tools/ci/diagnostics/native904",".github/workflows/shipped-profile-measure.yml"],out/"driver-before-build.tar.gz"))
        command("locked-js-install",["vp","install","--frozen-lockfile","--prefer-offline"],cwd=root,timeout=600)
        source_receipt(root,SOURCE)
        E.before(root,out,manifest,command)
        rust=command("actual-rustc",["rustc","-vV"],cwd=root).decode()
        cargo=command("actual-cargo",["cargo","-vV"],cwd=root).decode()
        active=command("actual-toolchain",["rustup","show","active-toolchain"],cwd=root).decode()
        assert "release: 1.100.0\n" in rust and cargo.startswith("cargo 1.100.0 ") and active.startswith("1.100.0-")
        C.checkpoint(out,manifest,"buildRuntime",{"rustc":rust,"cargo":cargo,"activeToolchain":active,
            "environment":{key:value for key,value in os.environ.items() if key.startswith(("CARGO_","RUST","RAYON","NODE_OPTIONS"))}})
        wild=Path(os.environ["RUNNER_TEMP"])/"wild-install/wild";clang=Path(shutil.which("clang")).resolve(strict=True)
        config=(Path(os.environ.get("CARGO_HOME",str(Path.home()/".cargo")))/"config.toml").read_text()
        section=re.search(r"\[target\.x86_64-unknown-linux-gnu\]\n([\s\S]*?)(?=\n\[|$)",config)
        assert section and re.search(r'^linker = "clang"$',section[1],re.M)
        assert '"-Clink-arg=--ld-path='+str(wild)+'"' in section[1]
        command("actual-wild",[str(wild),"--version"],cwd=root);command("actual-clang",[str(clang),"--version"],cwd=root)
        runtime=json.loads(command("actual-node",["vp","exec","node","--input-type=module","-e",
            'console.log(JSON.stringify({node:process.execPath,version:process.version,arch:process.arch,platform:process.platform}))'],cwd=root))
        assert runtime["version"]=="v24.14.0" and Path(runtime["node"]).resolve().is_relative_to(root/"node_modules")
        C.checkpoint(out,manifest,"functionalRuntime",runtime)
        C.checkpoint(out,manifest,"imagesBefore",{"node":file_receipt(Path(runtime["node"]).resolve()),"wild":file_receipt(wild),"clang":file_receipt(clang)})
        inputs=installed_inputs(root);C.atomic_json(out/"installed-inputs-before.json",inputs)
        C.checkpoint(out,manifest,"installedInputsBefore",{"sha256":C.sha((out/"installed-inputs-before.json").read_bytes()),"filesAndLinks":len(inputs)})
        command("original-loader-wire-plan",[runtime["node"],str(HERE/"prepare-plan.mjs"),str(root),str(out/"planned-wires.json")],cwd=root)
        plan=json.loads((out/"planned-wires.json").read_text());assert len(plan)==904
        C.checkpoint(out,manifest,"plannedWires",file_receipt(out/"planned-wires.json"))
        env=dict(os.environ);env.update(CI="true",CARGO_TARGET_DIR=str(out/"target"),CARGO_INCREMENTAL="0",
            VIZE_LINTER_API_EVIDENCE_DIR=str(out/"original-evidence"))
        C.checkpoint(out,manifest,"activePrebuild",{"argv":BUILD,"cwd":str(root),"timeoutSeconds":300,
            "CARGO_TARGET_DIR":env["CARGO_TARGET_DIR"],"CARGO_INCREMENTAL":"0","targetStartedEmpty":True})
        rows=[json.loads(line) for line in command("streamed-fresh-example-prebuild",BUILD,cwd=root,env=env,timeout=300).splitlines()]
        capture_prebuild(rows,root,out,manifest)
        current_source=source_receipt(root,SOURCE)
        assert current_source["canonicalSha256"]==manifest["sourceBefore"]["canonicalSha256"] and current_source["observedSha256"]==manifest["sourceBefore"]["observedSha256"]
        assert installed_inputs(root)==inputs and C.config_files(root)==manifest["configurationsBefore"]
        for key in list(env):
            if key.startswith("NODE_TEST_") or key in ["NODE_CHANNEL_FD","NODE_UNIQUE_ID","NODE_V8_COVERAGE"]:del env[key]
        env.update(VIZE_NATIVE_ROOT=str(root),VIZE_NATIVE_OUT=str(out),VIZE_NATIVE_PREBUILD_SHA256=manifest["prebuiltBefore"]["sha256"])
        C.checkpoint(out,manifest,"testStarted",True)
        command("unchanged-original-native904-test",
            [runtime["node"],"--import",str(HERE/"capture-spawn.mjs"),"--test","--test-concurrency=1","tests/tooling/differential-linter-api-execution.test.ts"],
            cwd=root,env=env,timeout=1200)
    C.guarded(campaign,lambda failure:finish(root,driver_root,out,manifest,failure))

if __name__=="__main__":
    if sys.argv[1:2]==["--finally"]:
        root,out=[Path(value).resolve() for value in sys.argv[2:4]];out.mkdir(exist_ok=True);(out/"raw").mkdir(exist_ok=True)
        driver_root=Path(C.git(HERE,"rev-parse","--show-toplevel").decode().strip()).resolve()
        manifest=json.loads((out/"manifest.json").read_text()) if (out/"manifest.json").exists() else {"driver":os.environ["GITHUB_WORKFLOW_SHA"],"custodyAfter":{"state":"not-reached"}}
        if (out/"custody-after.json").exists():C.atomic_bytes(out/"controller-custody-after.json",(out/"custody-after.json").read_bytes())
        failure=None if manifest.get("custodyAfter",{}).get("state")=="complete" else RuntimeError("Prior failure/not-reached remains held")
        finish(root,driver_root,out,manifest,failure)
    else:main()
