"""Scratch exact-source Options observations; all raw receipts survive failure."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys


def sha(data):
    return hashlib.sha256(data).hexdigest()


def instructions(content, stderr):
    def one(pattern):
        found = re.findall(pattern, content, re.M)
        assert len(found) == 1, f"missing/duplicate {pattern}"
        return found[0]
    assert one(r"^events: (.+)$").split() == ["Ir"]
    positions = len(one(r"^positions: (.+)$").split())
    header = list(map(int, one(r"^summary: ([0-9 ]+)$").split()))
    footer = list(map(int, one(r"^totals: ([0-9 ]+)$").split()))
    assert len(header) == len(footer) == 1
    count = footer[0]
    assert count > 0 and header[0] in [0, count]
    collected = re.findall(r"^==[0-9]+== Collected :\s+([0-9 ]+)$", stderr, re.M)
    assert len(collected) == 1 and int(collected[0].strip()) == count
    exclusive, association = 0, False
    for line in content.splitlines():
        if line.startswith("calls="):
            association = True
        elif line and line[0] in "*+-0123456789":
            costs = line.split()[positions:]
            if association:
                association = False
            elif costs:
                exclusive += int(costs[0])
    assert exclusive == count, "exclusive body/footer mismatch"
    return count


def self_test():
    good = "positions: line\nevents: Ir\nsummary: 0\nfn=original\n1 12\ncfn=helper\ncalls=1 1\n1 9\nfn=helper\n1 9\ntotals: 21\n"
    stderr = "==42== Collected : 21\n"
    assert instructions(good, stderr) == 21
    bad = [(good.replace("totals: 21", "totals: 0"), stderr),
           (good.replace("totals: 21\n", ""), stderr),
           (good + "totals: 21\n", stderr),
           (good.replace("summary: 0", "summary: 22"), stderr),
           (good.replace("Ir", "Dr"), stderr),
           (good.replace("1 12", "1 11"), stderr),
           (good, stderr.replace("21", "20")), (good, "")]
    for content, receipt in bad:
        try:
            instructions(content, receipt)
        except AssertionError:
            continue
        raise AssertionError("invalid instruction evidence admitted")
    print("8 invalid/empty/duplicate/header/body/footer/collected controls passed")


CASES = [
    ("props", "export default {props:['value'], inject:['service']}", ["value", "service"], ["value", "service"]),
    ("direct-object", "export default {data(){return {value:1}}}", ["value"], ["value"]),
    ("module-return", "const state={value:1}; export default {data(){return state}}", ["value"], ["value"]),
    ("arrow-module-return", "const state={value:1}; export default {data:()=>state}", ["value"], ["value"]),
    ("multi-module-return", "const state={value:1}; export default {data(){const a=1;const b=2;return state}}", ["value"], ["value"]),
    ("eight-locals-direct-object", "export default {data(){const a=1;const b=2;const c=3;const d=4;const e=5;const f=6;const g=7;const h=8;return {value:a}}}", ["value"], ["value"]),
    ("eight-locals-module-return", "const state={value:1}; export default {data(){const a=1;const b=2;const c=3;const d=4;const e=5;const f=6;const g=7;const h=8;return state}}", ["value"], ["value"]),
    ("fixed-local-shadow", "const state={moduleOnly:1}; export default {data(){const state={localOnly:2};return state}}", ["moduleOnly"], ["localOnly"]),
    ("unrelated-block", "const state={value:1}; export default {data(){{const unrelated=1;}return state}}", ["value"], ["value"]),
    ("unrelated-class", "const state={value:1}; export default {data(){class Unrelated{}return state}}", ["value"], ["value"]),
    ("nested-function-var", "const state={value:1}; export default {data(){function nested(){var state={other:2}}return state}}", ["value"], ["value"]),
    ("deep-unrelated-block", "const state={value:1}; export default {data(){" + "{"*2048 + "const unrelated=1;" + "}"*2048 + "return state}}", ["value"], ["value"]),
    ("fixed-parameter-shadow", "const state={moduleOnly:1}; export default {data(state){return state}}", ["moduleOnly"], []),
    ("fixed-deep-var-shadow", "const state={moduleOnly:1}; export default {data(){" + "{"*2048 + "var state={nestedOnly:2};" + "}"*2048 + "return state}}", ["moduleOnly"], []),
]


def expected(source, names):
    owner = [source.index("export default ") + len("export default "), len(source)]
    keys = ["props", "inject"] if source.startswith("export default {props") else ["data"]
    option_keys = []
    for name in keys:
        start = source.index(name, owner[0])
        option_keys.append({"name": [start, start+len(name)], "key": [start, start+len(name)]})
    members = []
    for name in names:
        start = source.index(name)
        quoted = source[start-1:start] == "'"
        key = [start-int(quoted), start+len(name)+int(quoted)]
        kind = ("Prop" if name == "value" else "Inject") if len(keys) == 2 else "Data"
        members.append({"kind":kind,"name":[start,start+len(name)],"text":name,"key":key,"owner":owner})
    return {"shape":"Options","declaration":owner,"optionKeys":option_keys,"members":members,"escaped":[]}


def main():
    base_dir, head_dir, out = map(lambda s: Path(s).resolve(), sys.argv[1:4])
    base, head = sys.argv[4:6]
    driver = Path(__file__).resolve().parent
    out.mkdir(parents=True, exist_ok=False)
    raw = out / "raw"
    raw.mkdir()
    def command(label, args, cwd=None, env=None, timeout=2400):
        try:
            result = subprocess.run(args, cwd=cwd, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
        except subprocess.TimeoutExpired as error:
            (raw/f"{label}.stdout").write_bytes(error.stdout or b"")
            (raw/f"{label}.stderr").write_bytes(error.stderr or b"")
            (raw/f"{label}.status.json").write_text(json.dumps({"argv":args,"timeout":timeout}))
            raise
        (raw/f"{label}.stdout").write_bytes(result.stdout)
        (raw/f"{label}.stderr").write_bytes(result.stderr)
        (raw/f"{label}.status.json").write_text(json.dumps({"argv":args,"returncode":result.returncode}))
        assert result.returncode == 0, f"{label} failed: {result.returncode}"
        return result.stdout
    for name, args in [("rustc",["rustc","-Vv"]),("valgrind",["valgrind","--version"]),("uname",["uname","-a"]),("packages",["dpkg-query","-W","valgrind","libc6"])]:
        command(name,args)
    assert (raw/"valgrind.stdout").read_text().strip() == "valgrind-3.22.0"
    assert "release: 1.100.0\n" in (raw/"rustc.stdout").read_text()
    assert "host: x86_64-unknown-linux-gnu\n" in (raw/"rustc.stdout").read_text()
    assert command("driver-head",["git","-C",str(driver),"rev-parse","HEAD"]).decode().strip() == os.environ["GITHUB_WORKFLOW_SHA"]
    manifest = {"base":base,"head":head,"driver":os.environ["GITHUB_WORKFLOW_SHA"],"sources":[],"binaries":{},"driverSources":[],"scope":"Actual L2 producer+OptionsObserver, parser and returned values' destruction outside windows; normal shipping-product comparison is separate."}
    for path in [Path(__file__),driver/"profile.rs"]:
        data = path.read_bytes()
        rel = "tools/benchmarks/observations/options-return-scope/" + path.name
        assert command(f"driver-source-{path.stem}",["git","-C",str(driver),"show",f"{manifest['driver']}:{rel}"]) == data
        manifest["driverSources"].append({"path":rel,"sha256":sha(data),"bytes":len(data)})
        (out/"driver").mkdir(exist_ok=True)
        (out/"driver"/path.name).write_bytes(data)
    command("fetch-comparison-base",["git","fetch","--depth=1","origin",base],cwd=head_dir)
    changed = command("candidate-paths",["git","diff","--name-only",base,head],cwd=head_dir).decode().splitlines()
    assert set(changed) == {
        "crates/vize_atelier_sfc/tests/options_return_scope.rs",
        "davinci/vize_l2/src/framework/vue/options/read.rs",
        "davinci/vize_l2/src/framework/vue/options/read/returns.rs",
        "davinci/vize_l2/tests/fixtures/vue_options_local_returns.json",
        "davinci/vize_l2/tests/vue_options_local_returns.rs",
        "tests/tooling/vue-options-return-scope-runtime.test.ts",
        "docs/davinci/plan/storage-inventory.tsv",
        "davinci/vize_l2/tests/fixtures/vue_options_prototype_returns.json",
        "davinci/vize_l2/tests/vue_options_prototype_returns.rs",
        "tests/tooling/vue-options-prototype-return-runtime.test.ts",
    }, "unexpected source change outside reviewed closure"
    command("candidate-patch",["git","diff","--binary",base,head],cwd=head_dir)
    (out/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    lock = None
    binaries = {}
    for side, root, commit in [("base",base_dir,base),("head",head_dir,head)]:
        assert re.fullmatch("[0-9a-f]{40}",commit)
        assert command(f"{side}-head",["git","rev-parse","HEAD"],cwd=root).decode().strip() == commit
        assert not command(f"{side}-clean",["git","status","--porcelain"],cwd=root)
        data = (root/"Cargo.lock").read_bytes()
        assert lock is None or data == lock
        lock = data
        (out/"Cargo.lock").write_bytes(data)
        for path in ["davinci/vize_l2/src/framework/vue/options/read.rs","davinci/vize_l2/src/framework/vue/options/read/returns.rs"]:
            if not (root/path).exists():
                continue
            data = (root/path).read_bytes()
            assert command(f"{side}-source-{Path(path).stem}",["git","show",f"{commit}:{path}"],cwd=root) == data
            dest = out/"sources"/side/path
            dest.parent.mkdir(parents=True,exist_ok=True)
            dest.write_bytes(data)
            manifest["sources"].append({"side":side,"path":path,"sha256":sha(data),"bytes":len(data)})
        target = out/f"target-{side}"
        assert not target.exists(), "refusing reused Cargo target"
        target.parent.mkdir(parents=True,exist_ok=True)
        example = root/"tools/benchmarks/crates/davinci_harness/examples/options_scope_profile.rs"
        assert not example.exists()
        example.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(driver/"profile.rs",example)
        build_env = {**os.environ,"CARGO_TARGET_DIR":str(target),"CARGO_INCREMENTAL":"0","RUSTFLAGS":"-C target-cpu=x86-64","SOURCE_DATE_EPOCH":"1795532544"}
        build = command(f"{side}-build",["cargo","build","--locked","--profile","ci-opt","-p","davinci_harness","--features","instruction-counts","--example","options_scope_profile","--message-format=json"],cwd=root,env=build_env)
        rows = [json.loads(line) for line in build.splitlines()]
        artifacts = [r for r in rows if r.get("reason")=="compiler-artifact" and r.get("executable") and r.get("target",{}).get("name")=="options_scope_profile"]
        assert len(artifacts)==1 and not artifacts[0]["fresh"]
        binary = Path(artifacts[0]["executable"])
        binaries[side]=binary
        digest = sha(binary.read_bytes())
        retained = out/"binaries"/side/"options_scope_profile"
        retained.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(binary,retained)
        assert retained.read_bytes()==binary.read_bytes()
        manifest["binaries"][side]={"sha256":digest,"beforeSha256":digest,"retainedSha256":sha(retained.read_bytes()),"bytes":binary.stat().st_size,"recipe":["ci-opt","instruction-counts","target-cpu=x86-64"],"fresh":False}
        assert example.read_bytes()==(driver/"profile.rs").read_bytes()
        local_packages = sorted({str(Path(row["manifest_path"]).parent.relative_to(root)) for row in rows if row.get("reason")=="compiler-artifact" and row.get("manifest_path") and Path(row["manifest_path"]).is_relative_to(root)})
        closure = ["Cargo.lock","Cargo.toml",*local_packages]
        closure.extend(path for path in [".cargo","rust-toolchain.toml"] if (root/path).exists())
        archive = out/f"source-closure-{side}.tar.gz"
        with archive.open("wb") as stream:
            archived = subprocess.run(["git","archive","--format=tar.gz",commit,"--",*closure],cwd=root,stdout=stream,stderr=subprocess.PIPE)
        (raw/f"{side}-archive.stderr").write_bytes(archived.stderr)
        assert archived.returncode==0
        manifest.setdefault("sourceArchives",{})[side]={"gitCommit":commit,"sha256":sha(archive.read_bytes()),"bytes":archive.stat().st_size,"paths":closure}
        (out/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    manifest["lockSha256"] = sha(lock)
    assert manifest["binaries"]["base"]["sha256"] != manifest["binaries"]["head"]["sha256"], "wrong-source/shared-target artifact"
    (out/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    guest={"PATH":"/usr/bin:/bin","LANG":"C","LC_ALL":"C","MIMALLOC_RESERVE_OS_MEMORY":"128MiB","MIMALLOC_PURGE_DELAY":"-1","MIMALLOC_VERBOSE":"1","GLIBC_TUNABLES":"glibc.cpu.hwcaps=-AVX,-AVX2,-AVX512F,-AVX512VL,-AVX512BW,-AVX_Fast_Unaligned_Load,-ERMS,-FSRM,-Prefer_ERMS,-Prefer_FSRM,-SSSE3,-SSE4_1,-SSE4_2"}
    probe = out/"probe"
    fixture = out/"input.js"
    cases = [{"id":id,"source":source,"sourceSha256":sha(source.encode()),"base":expected(source,before),"head":expected(source,after)} for id,source,before,after in CASES]
    (out/"cases.json").write_text(json.dumps(cases,indent=2)+"\n")
    results=[]
    def run(side, case, mode, warm, run):
        if probe.exists() or probe.is_symlink(): probe.unlink()
        probe.symlink_to(binaries[side])
        fixture.write_text(case["source"])
        label=f"{case['id']}-{warm}-{mode}-{run}-{side}"
        args=[str(probe),str(fixture),mode,warm]
        env=dict(guest)
        if mode=="ir":
            env["VIZE_INSTRUCTION_COUNTS"]="1"
            prefix=raw/f"{label}.callgrind"
            args=["valgrind","--tool=callgrind","--instr-atstart=no","--cache-sim=no","--branch-sim=no","--error-exitcode=97",f"--callgrind-out-file={prefix}",*args]
        output=command(label,args,env=env,timeout=300)
        packet=json.loads(output)
        assert packet["packet"]==case[side], f"{label}: actual full packet differs from authored oracle"
        assert packet["warm"]==(warm=="warm") and packet["mode"]==mode
        assert packet["sourceBytes"]==len(case["source"].encode())
        packet.update({"side":side,"id":case["id"],"run":run})
        if mode=="ir":
            assert list(raw.glob(f"{label}.callgrind*"))==[prefix], "unexpected split/duplicate dumps"
            packet["instructions"]=instructions(prefix.read_text(),(raw/f"{label}.stderr").read_text())
        results.append(packet)
        (out/"observations.json").write_text(json.dumps(results,indent=2)+"\n")
        return packet
    # Complete actual changed-function witnesses precede every measurement
    # campaign, so a cached predecessor cannot pass using matching fast paths.
    witness=next(case for case in cases if case["id"]=="fixed-local-shadow")
    for side in ["base","head"]:
        run(side,witness,"alloc","cold",0)
    failures=[]
    for case in cases:
        for warm in ["cold","warm"]:
            for mode in ["alloc","ir"]:
                measured={"base":[],"head":[]}
                for repetition in range(1,4):
                    for side in (["base","head"] if repetition%2 else ["head","base"]):
                        measured[side].append(run(side,case,mode,warm,repetition))
                key="allocation" if mode=="alloc" else "instructions"
                for side in ["base","head"]:
                    if not all(row[key]==measured[side][0][key] for row in measured[side]):
                        failures.append({"id":case["id"],"side":side,"window":warm,"mode":mode,"nondeterministic":[row[key] for row in measured[side]]})
                if case["base"]==case["head"]:
                    assert measured["base"][0]["completeDebug"]==measured["head"][0]["completeDebug"]
                    before,after=measured["base"][0][key],measured["head"][0][key]
                    regressed=(after!=before) if mode=="alloc" else (after>before)
                    if regressed: failures.append({"id":case["id"],"window":warm,"mode":mode,"base":before,"head":after})
    for side,binary in binaries.items():
        retained = out/"binaries"/side/"options_scope_profile"
        after = sha(binary.read_bytes())
        assert after==sha(retained.read_bytes())==manifest["binaries"][side]["beforeSha256"]
        manifest["binaries"][side]["afterSha256"]=after
    (out/"manifest.json").write_text(json.dumps(manifest,indent=2)+"\n")
    (out/"summary.json").write_text(json.dumps({"failures":failures,"observations":len(results),"cases":len(cases)},indent=2)+"\n")
    assert not failures, f"deterministic unaffected-path regressions: {failures}"


if __name__=="__main__":
    if sys.argv[1:]==["--self-test"]:
        self_test()
    else:
        main()
