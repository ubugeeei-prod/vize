"""One supplementary source-paired recorded-SFC campaign; no original gate is replaced."""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

from metrics import (HEAP_FIELDS, LATENCY_QUARTETS, LATENCY_T_CRITICAL, heap_window,
                     instruction_count, latency_estimate, latency_failures, positive_cells,
                     recording_proof, reject_growth, run_packet, self_test, build_environment,
                     fresh_target, cargo_executable, run_with_final_custody)

BASE = "70d043ca33307ce285157ed39a3f9ddc9bd62e4f"
BASE_TREE = "758a0cbd41dbd82a67a58f3e24507a928c757430"
HEAD = "004e50274f8016a6df43b0213067386d597e932c"
HEAD_TREE = "dd4c9bddad90ccf866d80304bea763666a894602"
SYMBOL = "recorded_sfc_compile"
ALLOCATION_SOURCE = "tools/benchmarks/scripts/content-mapper-normalize-alloc.rs.txt"
ALLOCATION_HASH = "f5b126d4dc54a930e7b0c1877934887b2df5cab6cdb9f625bef9e4d22ba25e59"
FIXTURES = [
    ("small", 710, "ef9085ae0ab29f6b78b63501bd59d8c082c0bd61a121ff40e184d1e451cee5c4"),
    ("medium", 4259, "3441d40e72fe4389030fa0aa89928ad89c21fda4c582e40cdefc90ca2747b3bb"),
    ("large", 30828, "de3a98116a638d0edc636b74c23d932a11361a7cda7b5aaaae2f030ba1903751"),
    ("stress-deep", 10378, "3998942a7f6d01c8c6c049c948f66536a39fde77a890cc02b2d51d62cb9da1e9"),
    ("stress-wide", 5702, "25634390c7046b6842046bdfcbbd7fe9f460b46ecba78e2f0d00ecf509f7e866"),
    ("stress-interp", 8140, "d21d6b6944f6fb4f02b5c545e65e3ee87170ee386f5ac5792be37e40235a9f92"),
]
SNAPSHOT = [
    "Cargo.toml", "Cargo.lock", ".cargo/config.toml", "rust-toolchain.toml", "tsconfig.json",
    "crates/vize_atelier_sfc/Cargo.toml", "crates/vize_atelier_sfc/src/compile/entry.rs",
    "crates/vize_atelier_sfc/src/compile_template.rs",
    "crates/vize_atelier_sfc/tests/recorded_template_maps.rs",
    "crates/vize_atelier_sfc/tests/recorded_template_maps/outcomes.txt",
    "crates/vize_atelier_dom/tests/l4_recorded_links.rs",
    "crates/vize_atelier_dom/src/compile/recorded_map.rs",
    "davinci/vize_l4/src/framework/vue/dom/budget.rs",
    "davinci/vize_l4/src/framework/vue/dom/budget/recorded.rs",
    "davinci/vize_l4/src/targets/dom/artifact/run.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/recorded.rs",
    "tools/benchmarks/crates/davinci_harness/src/fixtures.rs", ALLOCATION_SOURCE,
    "davinci/vize_l0/src/string_builder/text_buf.rs",
    "davinci/vize_l4/src/lang/tsrx/dom.rs", "davinci/vize_l4/src/write.rs",
    "davinci/vize_l4/src/write/tests.rs", "docs/davinci/plan/storage-inventory.tsv",
    "davinci/vize_l4/src/targets/dom/artifact/buf.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/links.rs",
    "davinci/vize_l4/src/targets/dom/artifact/links/static_tree.rs",
    "davinci/vize_l4/src/lang/tsrx/erase.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/recorded_spans.rs",
    "davinci/vize_l4/src/targets/dom.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/preamble.rs",
    'crates/vize_atelier_core/src/codegen/source_map.rs',
    'crates/vize_atelier_sfc/src/module_map.rs',
]
HEAD_SOURCES = [
    "davinci/vize_l4/src/targets/dom/render_capacity.rs",
    "davinci/vize_l4/src/targets/dom/artifact/buf/preamble/capacity.rs",
]
DRIVER_PREFIX = "tools/benchmarks/observations/recorded-sfc-cost/"
WORKFLOW = ".github/workflows/recorded-sfc-cost.yml"
GENERATED = "crates/vize_atelier_sfc/examples/recorded_sfc_cost_observer"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def main():
    base, head, out = [Path(value).resolve() for value in sys.argv[1:4]]
    out.mkdir(parents=True, exist_ok=False)
    raw = out / "raw"
    raw.mkdir()

    def command(label, args, cwd=None, env=None, timeout=240, allow_failure=False):
        assert not (raw / f"{label}.status.json").exists(), "duplicate raw command label: " + label
        try:
            result = subprocess.run(args, cwd=cwd, env=env, capture_output=True, timeout=timeout)
        except subprocess.TimeoutExpired as error:
            (raw / f"{label}.stdout").write_bytes(error.stdout or b"")
            (raw / f"{label}.stderr").write_bytes(error.stderr or b"")
            (raw / f"{label}.status.json").write_text(json.dumps({"argv": args, "cwd": str(cwd), "timeout": timeout}))
            raise
        (raw / f"{label}.stdout").write_bytes(result.stdout)
        (raw / f"{label}.stderr").write_bytes(result.stderr)
        (raw / f"{label}.status.json").write_text(json.dumps({"argv": args, "cwd": str(cwd), "returncode": result.returncode}))
        if not allow_failure:
            assert result.returncode == 0, f"{label}: {result.stderr.decode(errors='replace')}"
        return result

    def git(label, root, *args):
        return command(label, ["git", "-C", str(root), *args]).stdout

    driver_root = Path(__file__).resolve().parent
    driver_sha = os.environ.get("GITHUB_WORKFLOW_SHA")
    own = {}
    roots = {"base": base, "head": head}
    commits = {"base": BASE, "head": HEAD}
    trees = {"base": BASE_TREE, "head": HEAD_TREE}
    input_file = out / "inputs.json"
    common_env = {**os.environ, "CARGO_INCREMENTAL": "0", "CARGO_TERM_COLOR": "never", "RAYON_NUM_THREADS": "1"}
    manifest = {"base": BASE, "head": HEAD, "trees": trees, "driver": driver_sha,
        "driverSources": own, "toolchain": None, "cargo": None, "valgrind": None, "profile": "ci-opt",
        "features": "native (default shipping feature set); no legacy differential in measured binaries",
        "allocator": "ordinary System for latency/Ir; separately built counting-System for heap",
        "window": "recorded_sfc_compile: options + parse_sfc + adapter compile + descriptor destruction, all callees; returned result destruction and packet serialization excluded",
        "latency": {"quartetsPerCasePhase": LATENCY_QUARTETS, "sequence": ["base", "head", "head", "base"],
            "estimator": "mean paired log(head quartet ns / base quartet ns)", "confidence": 0.95,
            "interval": "two-sided Student-t, sample standard error, df=5", "tCritical": LATENCY_T_CRITICAL,
            "directionalSignMinimum": 5,
            "verdicts": "coherent-slowdown: lower>0 and at least5 slower; evidence-of-no-slowdown: upper<0 and at least5 faster; otherwise uncertain HOLD",
            "policy": "retain every quartet/call/slower count; no percent waiver, outlier discard, selective rerun or corpus averaging; uncertainty is unqualified"},
        "instructions": "same preserved ordinary binaries; cold 1 call, warm 5 warmup + 8 measured calls; three repetitions; every positive call fails, including warmups",
        "heap": "one separate counting-System process per source; cold/warm labels mean first/second ordered 12-case corpus pass, with no per-case process reset or five-warmup claim",
        "options": "recorded_template_maps.rs compile helper; both source_map flags true; Standard/default matcher/experimental defaults; nuxt_page_meta=false; project=None; both adapter modes",
        "runtimeCwd": str(base), "scope": "six original byte-pinned LADDER SFCs; supplementary only; no RSS or shipping-size claim",
        "sources": [], "fixtures": [], "targets": {}, "binaries": {}, "compilerCommands": {},
        "recordingEntrySymbols": {}, "stagedObservers": [], "targetReceipts": {},
        "metadataTargets": {}, "metadataTargetReceipts": {}, "cargoArtifacts": {},
        "cargoPackages": {}, "targetReuse": {}, "finalCustodyVerified": False}
    report = {"manifest": manifest, "packets": {}, "recording": {}, "heap": [], "latency": [],
              "latencyEstimates": [], "instructions": [], "guards": [], "failures": []}

    def save():
        (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        (out / "report.json").write_text(json.dumps(report, indent=2) + "\n")

    def fail(kind, **values):
        report["failures"].append({"kind": kind, **values})

    def custody(phase):
        failures = []
        def check(label, operation):
            try:
                assert operation(), label
            except BaseException as error:
                failures.append({"check": label, "type": type(error).__name__, "message": str(error)})
        check("driver-head", lambda: git("driver-" + phase, driver_root, "rev-parse", "HEAD").decode().strip() == driver_sha)
        for filename in HEAD_SOURCES:
            check("base-absent-" + filename, lambda filename=filename: not (base / filename).exists() and not (base / filename).is_symlink())
        for side, root in roots.items():
            check(side + "-head", lambda side=side, root=root: git(side + "-" + phase + "-head", root, "rev-parse", "HEAD").decode().strip() == commits[side])
            check(side + "-tree", lambda side=side, root=root: git(side + "-" + phase + "-tree", root, "rev-parse", "HEAD^{tree}").decode().strip() == trees[side])
            check(side + "-clean", lambda side=side, root=root: git(side + "-" + phase + "-clean", root, "status", "--porcelain", "--untracked-files=no").strip() == b"")
            expected = [GENERATED + "/allocations.rs", GENERATED + "/main.rs"] if side in manifest["stagedObservers"] else []
            check(side + "-untracked", lambda side=side, root=root, expected=expected: git(side + "-" + phase + "-untracked", root, "ls-files", "--others", "--exclude-standard").decode().splitlines() == expected)
            for entry in manifest["sources"] + manifest["fixtures"]:
                if entry["side"] == side:
                    check(side + "-source-" + entry["path"], lambda entry=entry, root=root: sha((root / entry["path"]).read_bytes()) == entry["sha256"])
                    check(side + "-snapshot-" + entry["path"], lambda entry=entry, side=side: sha((out / "sources" / side / entry["path"]).read_bytes()) == entry["sha256"])
            if side in manifest["stagedObservers"]:
                check(side + "-observer", lambda root=root: sha((root / GENERATED / "main.rs").read_bytes()) == own[DRIVER_PREFIX + "harness.rs"])
                check(side + "-allocator", lambda root=root: sha((root / GENERATED / "allocations.rs").read_bytes()) == ALLOCATION_HASH)
        if "inputSha256" in manifest:
            check("inputs", lambda: sha(input_file.read_bytes()) == manifest["inputSha256"])
        for name, digest in manifest["binaries"].items():
            check(name, lambda name=name, digest=digest: sha((out / name).read_bytes()) == digest)
        for filename, digest in own.items():
            actual = driver_root / Path(filename).name if filename != WORKFLOW else driver_root.parents[3] / WORKFLOW
            check(filename, lambda actual=actual, digest=digest: sha(actual.read_bytes()) == digest)
        return failures

    def observe(label, side, mode, index=None, phase=None, variant="ordinary"):
        args = [str(out / (side + "-" + variant)), mode, str(input_file)]
        if index is not None:
            args += [str(index), phase]
        return json.loads(command(label, args, cwd=base, env=common_env).stdout)

    def work():
        build_environment(os.environ)
        assert git("driver-head", driver_root, "rev-parse", "HEAD").decode().strip() == driver_sha
        for filename in [DRIVER_PREFIX + name for name in ["observe.py", "metrics.py", "harness.rs"]] + [WORKFLOW]:
            blob = git("driver-" + Path(filename).name, driver_root, "show", f"{driver_sha}:{filename}")
            actual = driver_root / Path(filename).name if filename != WORKFLOW else driver_root.parents[3] / WORKFLOW
            assert actual.read_bytes() == blob
            own[filename] = sha(blob)
        toolchain = command("rustc", ["rustc", "-Vv"]).stdout.decode()
        cargo = command("cargo", ["cargo", "-Vv"]).stdout.decode()
        assert re.search(r"^release: 1\.100\.0$", toolchain, re.M)
        assert re.search(r"^host: x86_64-unknown-linux-gnu$", toolchain, re.M)
        assert re.search(r"^release: 1\.100\.0$", cargo, re.M)
        valgrind = command("valgrind", ["valgrind", "--version"]).stdout.decode().strip()
        assert valgrind == "valgrind-3.22.0", "use the version of the reviewed complete-window recipe"
        for label, args in [("uname", ["uname", "-a"]), ("clang", ["clang", "--version"]),
                            ("packages", ["dpkg-query", "-W", "libc6", "binutils", "valgrind"])]:
            command(label, args)
        manifest.update(toolchain=toolchain, cargo=cargo, valgrind=valgrind)
        for side, root in roots.items():
            assert git(side + "-head", root, "rev-parse", "HEAD").decode().strip() == commits[side]
            assert git(side + "-tree", root, "rev-parse", "HEAD^{tree}").decode().strip() == trees[side]
            assert git(side + "-clean", root, "status", "--porcelain").strip() == b""
            for index, filename in enumerate(SNAPSHOT + (HEAD_SOURCES if side == "head" else [])):
                blob = git(f"{side}-source-{index:02}", root, "show", f"{commits[side]}:{filename}")
                assert (root / filename).read_bytes() == blob
                target = out / "sources" / side / filename
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(blob)
                manifest["sources"].append({"side": side, "path": filename, "sha256": sha(blob)})
        manifest["baseAbsentSources"] = HEAD_SOURCES
        for index, filename in enumerate(HEAD_SOURCES):
            assert not git(f"base-capacity-absent-{index:02}", base, "ls-tree", "--name-only", BASE, "--", filename).strip()
            assert not (base / filename).exists() and not (base / filename).is_symlink()
        for filename in ["Cargo.toml", "Cargo.lock", ".cargo/config.toml", "rust-toolchain.toml",
                         "tsconfig.json", "crates/vize_atelier_sfc/Cargo.toml", ALLOCATION_SOURCE]:
            assert (base / filename).read_bytes() == (head / filename).read_bytes()
        boundary = {}
        for side, root in roots.items():
            filename = "davinci/vize_l4/src/targets/dom/artifact/run.rs"
            text = (root / filename).read_text()
            start = text.index("impl EmitBody for DomRecorded {")
            end = text.index("\n}\n", start) + 2
            block = text[start:end]
            boundary[side] = {"path": filename, "line": text[:start].count("\n") + 1,
                              "sha256": sha(block.encode()), "source": block}
        def normalized_body(block):
            return [line.strip() for line in block.splitlines()
                    if line.strip() and line.strip() not in {"#[inline]", "#[cold]", "#[inline(never)]"}]
        assert normalized_body(boundary["base"]["source"]) == normalized_body(boundary["head"]["source"])
        assert boundary["base"]["source"] == boundary["head"]["source"]
        assert "#[cold]" not in boundary["head"]["source"]
        assert "#[inline(never)]" not in boundary["head"]["source"]
        manifest["recordingEntryWitnessMode"] = "original recorded EmitBody source restored; actual stable whole-SFC entry and any remaining original recording symbols retained"
        manifest["recordingBoundarySourceWitness"] = boundary
        inputs = []
        for mode in ["inline", "separate"]:
            for name, size, digest in FIXTURES:
                filename = f"tools/benchmarks/crates/davinci_harness/fixtures/{name}.vue"
                before = git(f"base-{mode}-{name}", base, "show", f"{BASE}:{filename}")
                after = git(f"head-{mode}-{name}", head, "show", f"{HEAD}:{filename}")
                assert before == after and len(after) == size and sha(after) == digest
                for side, root in roots.items():
                    assert (root / filename).read_bytes() == after
                    if mode == "inline":
                        target = out / "sources" / side / filename
                        target.parent.mkdir(parents=True, exist_ok=True)
                        target.write_bytes(after)
                        manifest["fixtures"].append({"side": side, "name": name, "path": filename,
                                                      "bytes": size, "sha256": digest})
                inputs.append({"id": mode + "/" + name, "filename": name + ".vue", "mode": mode, "source": after.decode()})
        assert len(inputs) == len({item["id"] for item in inputs}) == 12
        input_file = out / "inputs.json"
        input_file.write_text(json.dumps(inputs, ensure_ascii=False) + "\n")
        manifest["inputSha256"] = sha(input_file.read_bytes())
        manifest["workloads"] = [{key: value for key, value in item.items() if key != "source"}
                                  | {"sourceSha256": sha(item["source"].encode())} for item in inputs]
        allocator = (base / ALLOCATION_SOURCE).read_bytes()
        assert sha(allocator) == ALLOCATION_HASH
        manifest["allocatorSha256"] = ALLOCATION_HASH
        for side, root in roots.items():
            directory = root / GENERATED
            assert not directory.exists()
            directory.mkdir(parents=True)
            (directory / "main.rs").write_bytes((driver_root / "harness.rs").read_bytes())
            (directory / "allocations.rs").write_bytes(allocator)
            manifest["stagedObservers"].append(side)
            metadata_target = out / ("metadata-" + side)
            manifest["metadataTargetReceipts"][side] = fresh_target(metadata_target)
            manifest["metadataTargets"][side] = str(metadata_target)
            metadata_env = {**common_env, "CARGO_TARGET_DIR": str(metadata_target)}
            build_environment(metadata_env, metadata_target)
            metadata = json.loads(command(side + "-cargo-metadata", ["cargo", "metadata", "--locked", "--no-deps", "--format-version", "1"], cwd=root, env=metadata_env).stdout)
            target = out / ("target-" + side)
            manifest["targetReceipts"][side] = fresh_target(target)
            manifest["targets"][side] = str(target)
            env = {**common_env, "CARGO_TARGET_DIR": str(target)}
            build_environment(env, target)
            assert not list(target.iterdir()), "target was not empty before its first build"
            manifest["targetReceipts"][side]["emptyBeforeFirstBuild"] = True
            for variant in ["ordinary", "heap"]:
                if variant == "heap":
                    assert git(side + "-before-heap-head", root, "rev-parse", "HEAD").decode().strip() == commits[side]
                    assert git(side + "-before-heap-clean", root, "status", "--porcelain", "--untracked-files=no").strip() == b""
                    assert sha((directory / "main.rs").read_bytes()) == own[DRIVER_PREFIX + "harness.rs"]
                    assert sha((directory / "allocations.rs").read_bytes()) == ALLOCATION_HASH
                    assert sha((out / (side + "-ordinary")).read_bytes()) == manifest["binaries"][side + "-ordinary"]
                    manifest["targetReuse"][side] = {"mode": "ordinary-to-heap only", "source": commits[side],
                        "ordinaryCopySha256": manifest["binaries"][side + "-ordinary"],
                        "ordinaryArtifactFresh": False, "heapArtifactFresh": None}
                build_environment(env, target)
                args = ["cargo", "rustc", "--message-format=json-render-diagnostics", "--verbose", "--locked", "--profile", "ci-opt", "-p", "vize_atelier_sfc",
                        "--features", "native", "--example", "recorded_sfc_cost_observer", "--", "--check-cfg=cfg(recorded_sfc_alloc)"]
                if variant == "heap":
                    args.append("--cfg=recorded_sfc_alloc")
                save()
                built = command(f"{side}-build-{variant}", args, cwd=root, env=env, timeout=1800)
                executable, package, artifact = cargo_executable(built.stdout.decode(), metadata, root, target, metadata_target)
                if side in manifest["cargoPackages"]:
                    assert manifest["cargoPackages"][side] == package
                manifest["cargoPackages"][side] = package
                manifest["cargoArtifacts"][side + "-" + variant] = artifact
                if variant == "heap":
                    manifest["targetReuse"][side]["heapArtifactFresh"] = artifact["fresh"]
                (raw / f"{side}-{variant}-artifact.json").write_text(json.dumps(artifact, indent=2) + "\n")
                text = (raw / f"{side}-build-{variant}.stderr").read_text()
                lines = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", text).splitlines()
                actual = [line for line in lines if "Running " in line and "--crate-name recorded_sfc_cost_observer" in line]
                assert len(actual) == 1
                assert all(flag in actual[0] for flag in ["opt-level=3", "lto=thin", "codegen-units=16", "linker=clang", 'feature="native"'])
                assert bool(re.search(r"--cfg(?:=| )recorded_sfc_alloc", actual[0])) == (variant == "heap")
                key = side + "-" + variant
                manifest["compilerCommands"][key] = actual[0]
                binary = out / key
                shutil.copyfile(executable, binary)
                binary.chmod(0o755)
                assert binary.read_bytes().startswith(b"\x7fELF")
                manifest["binaries"][key] = sha(binary.read_bytes())
            assert manifest["binaries"][side + "-ordinary"] != manifest["binaries"][side + "-heap"]
            symbols = command(side + "-symbols", ["nm", "--print-size", "--size-sort", "--demangle", str(out / (side + "-ordinary"))]).stdout.decode()
            wrapper = [line for line in symbols.splitlines() if line.endswith(" " + SYMBOL)]
            assert len(wrapper) == 1
            candidates = [line for line in symbols.splitlines() if "DomRecorded" in line and "EmitBody" in line and re.search(r"::emit_root(?:\.llvm\.[0-9]+)?$", line)]
            manifest["recordingEntrySymbols"][side] = candidates
            for index, line in enumerate(wrapper + candidates):
                start, length, _kind, _name = line.split(maxsplit=3)
                assert int(length, 16) > 0
                assembly = command(f"{side}-function-{index}", ["objdump", "--disassemble", "--demangle",
                    f"--start-address=0x{start}", f"--stop-address=0x{int(start, 16) + int(length, 16):x}", str(out / (side + "-ordinary"))]).stdout.decode()
                assert re.search(r"^\s*[0-9a-f]+:\s+[0-9a-f ]+\s+\S", assembly, re.M)
        assert manifest["binaries"]["base-ordinary"] != manifest["binaries"]["head-ordinary"]
        manifest["changedFunctionWitnessBeforeWindows"] = True

        assert not custody("before-windows"), "source/artifact custody failed before measurements"
        save()
        for side in roots:
            report["packets"][side] = observe(side + "-verify", side, "verify")
            proofs = observe(side + "-recording", side, "recording")
            report["recording"][side] = proofs
            assert len(proofs) == len(report["packets"][side]) == 12
            for index, (item, packet, proof) in enumerate(zip(inputs, report["packets"][side], proofs)):
                assert packet["id"] == proof["id"] == item["id"]
                result = packet["result"].get("Ok")
                if not result or not isinstance(result.get("map"), dict) or not isinstance(result.get("code"), str):
                    fail("missing-complete-recorded-output", side=side, id=item["id"])
                try:
                    recording_proof(proof, packet, item["id"])
                except (AssertionError, KeyError):
                    fail("actual-recording-proof", side=side, id=item["id"], proof=proof)
            heap = observe(side + "-heap", side, "allocations", variant="heap")
            assert len(heap) == 24
            report["heap"].append({"side": side, "windows": heap})
            if observe(side + "-heap-verify", side, "verify", variant="heap") != report["packets"][side]:
                fail("heap-binary-output", side=side)
        for index, item in enumerate(inputs):
            if report["packets"]["base"][index] != report["packets"]["head"][index]:
                fail("whole-code-diagnostics-map-packet", id=item["id"])
        for index, (before, after) in enumerate(zip(report["heap"][0]["windows"], report["heap"][1]["windows"])):
            identity, phase = inputs[index % 12]["id"], "cold" if index < 12 else "warm"
            heap_window(before, identity, phase)
            heap_window(after, identity, phase)
            report["failures"].extend(positive_cells("heap", {"id": identity, "phase": phase},
                {field: before[field] for field in HEAP_FIELDS}, {field: after[field] for field in HEAP_FIELDS}))
        save()
        for index, item in enumerate(inputs):
            for phase in ["cold", "warm"]:
                paired = []
                for repeat in range(LATENCY_QUARTETS):
                    quartet = []
                    for position, side in enumerate(["base", "head", "head", "base"]):
                        row = observe(f"latency-{index}-{phase}-{repeat}-{position}-{side}", side, "latency", index, phase)
                        run_packet(row, item["id"], "latency", phase)
                        quartet.append({"side": side, **row})
                    before = sum(quartet[0]["nanos"]) + sum(quartet[3]["nanos"])
                    after = sum(quartet[1]["nanos"]) + sum(quartet[2]["nanos"])
                    row = {"id": item["id"], "phase": phase, "repeat": repeat,
                           "quartet": quartet, "baseNs": before, "headNs": after, "deltaNs": after - before}
                    paired.append(row)
                    report["latency"].append(row)
                    save()
                estimate = latency_estimate(paired)
                report["latencyEstimates"].append({"id": item["id"], "phase": phase, **estimate})
                report["failures"].extend(latency_failures({"id": item["id"], "phase": phase}, estimate))
                save()
        for index, item in enumerate(inputs):
            for phase in ["cold", "warm"]:
                vectors = {side: [] for side in roots}
                for repeat in range(3):
                    sides = {}
                    for side in roots:
                        label = f"instructions-{index}-{phase}-{repeat}-{side}"
                        prefix = raw / (label + ".callgrind")
                        args = ["valgrind", "--tool=callgrind", "--error-exitcode=97", "--demangle=no", "--collect-atstart=no",
                            f"--toggle-collect={SYMBOL}", f"--zero-before={SYMBOL}", f"--dump-after={SYMBOL}",
                            f"--callgrind-out-file={prefix}", str(out / (side + "-ordinary")), "instructions", str(input_file), str(index), phase]
                        observed = json.loads(command(label, args, cwd=base, env=common_env).stdout)
                        warmups, measured = run_packet(observed, item["id"], "instructions", phase)
                        windows = sorted(raw.glob(prefix.name + ".*"), key=lambda path: int(path.name.rsplit(".", 1)[1]))
                        assert [int(path.name.rsplit(".", 1)[1]) for path in windows] == list(range(1, warmups + measured + 1))
                        counts = [instruction_count(path.read_text(), SYMBOL) for path in windows]
                        assert instruction_count(prefix.read_text(), require_positive=False) == 0, "instructions escaped complete wrapper windows"
                        sides[side] = {"allCalls": counts, "warmupCalls": warmups, "measuredCalls": measured}
                        vectors[side].append(counts)
                    for call, (before, after) in enumerate(zip(sides["base"]["allCalls"], sides["head"]["allCalls"])):
                        report["failures"].extend(positive_cells("instructions", {"id": item["id"], "phase": phase, "repeat": repeat, "call": call,
                            "warmup": call < sides["base"]["warmupCalls"]}, {"Ir": before}, {"Ir": after}))
                    report["instructions"].append({"id": item["id"], "phase": phase, "repeat": repeat, "sides": sides})
                    save()
                for side in roots:
                    if not all(vector == vectors[side][0] for vector in vectors[side]):
                        fail("nondeterministic-instruction-vectors", side=side, id=item["id"], phase=phase)
        # Original functional and stack oracles run unchanged, in fresh guard targets.
        for side, root in roots.items():
            target = out / ("guards-" + side)
            assert not target.exists()
            env = {**common_env, "CARGO_TARGET_DIR": str(target)}
            build_environment(env, target)
            for guard, args in [
                ("direct", ["-p", "vize_atelier_dom", "--test", "integration", "l4_recorded_links::", "--", "--test-threads=1"]),
                ("whole-sfc", ["-p", "vize_atelier_sfc", "--features", "legacy-dom-differential", "--test", "recorded_template_maps", "--", "--test-threads=1"]),
            ]:
                result = command(side + "-guard-" + guard, ["cargo", "test", "--locked", "--profile", "ci-opt", *args], cwd=root, env=env, timeout=1800, allow_failure=True)
                stdout = result.stdout.decode(errors="replace")
                passed = re.search(r"test result: ok\. ([1-9][0-9]*) passed; 0 failed;", stdout)
                stack_ok = guard != "direct" or "recorded_cached_trees_keep_deep_links_on_a_small_stack ... ok" in stdout
                ok = result.returncode == 0 and bool(passed) and stack_ok
                report["guards"].append({"side": side, "guard": guard, "returncode": result.returncode, "qualified": ok})
                if not ok:
                    fail("original-functional-stack-oracle", side=side, guard=guard)
                save()

    run_with_final_custody(work, lambda: custody("final"), manifest, report, save)
    print(json.dumps({"workloads": 12, "wholePacketsEqual": report["packets"]["base"] == report["packets"]["head"], "failures": len(report["failures"])}), flush=True)
    reject_growth(report["failures"])


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    else:
        main()
