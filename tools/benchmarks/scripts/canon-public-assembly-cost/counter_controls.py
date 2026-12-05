"""Independent synthetic text/real-file controls; no native/Valgrind execution."""
import copy
import inspect
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

import counter


ELF = "a" * 64  # Synthetic identity only, never represented as a real ELF.
MARKER = "canon_assembly_cost::run_once"
PROOF = {
    "elfSha256": ELF, "nmSha256": "b" * 64, "objdumpSha256": "c" * 64,
    "runOnceSymbols": {"4096": MARKER}, "directCallAddresses": [320],
    "instrumentedChains": [{"caller":"canon_assembly_cost::measure", "startAddress":256,
                            "zeroAddress":288, "callAddress":320, "target":4096, "stopAddress":352}],
    "requestConstants": {"VR_START_INSTRUMENTATION":0x43540004,
                         "VR_ZERO_STATS":0x43540002, "VR_STOP_INSTRUMENTATION":0x43540005},
}
GOOD = """# callgrind format
version: 1
creator: synthetic controls, not Valgrind execution
pid: 42
cmd: /synthetic/canon_assembly_cost measure
part: 1
positions: line
events: Ir
summary: 0
ob=(1) /synthetic/canon_assembly_cost
fl=(1) cost.rs
fn=(1) canon_assembly_cost::measure
0 7
cfn=(2) canon_assembly_cost::run_once
calls=1 0
0 23
fn=(2)
0 11
cfn=(3) parser
calls=1 0
0 12
fn=(3)
0 12
totals: 30
"""
LOG = "==42== Callgrind, a call-graph generating cache profiler\n==42== Collected : 30\n"


def main():
    results = []
    def positive(name, routine, expected=30):
        value = routine()
        assert value["count"] == value["wholeExclusiveIr"] == expected
        assert value["pid"] == 42 and value["runOnceCalleeCalls"] == 1
        results.append({"name":name, "state":"positive"})
    def refuse(name, routine):
        try:
            routine()
        except (AssertionError, OSError, ValueError, TypeError):
            results.append({"name":name, "state":"refused"})
        else:
            raise AssertionError("invalid evidence admitted: " + name)
    parse = lambda text=GOOD, log=LOG, proof=PROOF, digest=ELF, pid=None: counter.parse_counter(text,log,proof,digest,pid)
    # Exact original law came from immutable e3af, not this candidate output.
    assert counter.sha(inspect.getsource(counter.instructions).encode()) == "75973cfb24bcf134a0724d293ab4a4f5dce6f08f84ffd252838f03048a2e8386"
    results.append({"name":"verbatim immutable e3af reconciliation function", "state":"positive"})
    positive("compressed function/file IDs with full inclusive associations", parse)
    positive("header equal to complete total", lambda: parse(GOOD.replace("summary: 0", "summary: 30")))
    positive("independently known guest PID", lambda: parse(pid=42))
    positive("single thread metadata", lambda: parse(GOOD.replace("part: 1", "part: 1\nthread: 1")))
    positive("actual producer trailing association whitespace", lambda: parse(GOOD.replace("calls=1 0\n", "calls=1 0 \n")))
    positive("omitted zero cost position", lambda: parse(GOOD.replace("fn=(3)\n0 12", "fn=(3)\n0\n0 12")))
    # An unrelated frame stays in the whole total; marker matching is never
    # a selection of the reported metric.
    extra = GOOD.replace("totals: 30", "fn=unrelated_library_frame\n0 5\ntotals: 35")
    positive("all unrelated frame instructions included", lambda: parse(extra, LOG.replace("30", "35")), 35)
    multi = GOOD.replace("positions: line", "positions: instr line")
    multi = multi.replace("calls=1 0", "calls=1 0x2000 0")
    for cost in [7,23,11,12]:
        multi = multi.replace("\n0 "+str(cost)+"\n", "\n0x1000 0 "+str(cost)+"\n")
    positive("multiple subpositions and hexadecimal addresses", lambda: parse(multi))
    positive("relative/star compressed positions", lambda: parse(multi.replace("0x1000 0 11", "+4 * 11")))
    plain = GOOD
    for before, after in [("fn=(1) canon_assembly_cost::measure", "fn=canon_assembly_cost::measure"),
                          ("cfn=(2) canon_assembly_cost::run_once", "cfn=canon_assembly_cost::run_once"),
                          ("fn=(2)", "fn=canon_assembly_cost::run_once"),
                          ("cfn=(3) parser", "cfn=parser"), ("fn=(3)", "fn=parser")]:
        plain = plain.replace(before, after)
    positive("uncompressed names", lambda: parse(plain))
    recursive = GOOD.replace("0 23", "0 19").replace("0 12\nfn=(3)\n0 12", "0 8\nfn=(3)\n0 8\ncfn=(3)\ncalls=1 0\n0 4").replace("totals: 30", "totals: 26")
    positive("recursive nonmarker inclusive balance without any cost exclusion", lambda: parse(recursive, LOG.replace("30","26")), 26)

    text_cases = {
        "empty counter":"",
        "zero footer":GOOD.replace("totals: 30", "totals: 0"),
        "missing footer":GOOD.replace("totals: 30\n", ""),
        "duplicate footer":GOOD+"totals: 30\n",
        "wrong header":GOOD.replace("summary: 0", "summary: 31"),
        "foreign event":GOOD.replace("events: Ir", "events: Dr"),
        "extra event":GOOD.replace("events: Ir", "events: Ir Dr"),
        "duplicate events":GOOD.replace("events: Ir", "events: Ir\nevents: Ir"),
        "self cost mismatch":GOOD.replace("0 7", "0 6"),
        "unterminated file":GOOD[:-1],
        "CR normalization forbidden":GOOD.replace("\n", "\r\n"),
        "NUL byte":GOOD+"\0\n",
        "missing PID":GOOD.replace("pid: 42\n", ""),
        "duplicate PID":GOOD.replace("pid: 42", "pid: 42\npid: 42"),
        "extra foreign PID dump":GOOD+GOOD.replace("pid: 42", "pid: 43"),
        "missing part":GOOD.replace("part: 1\n", ""),
        "split part2":GOOD.replace("part: 1", "part: 2"),
        "duplicate parts":GOOD.replace("part: 1", "part: 1\npart: 1"),
        "split thread2":GOOD.replace("part: 1", "part: 1\nthread: 2"),
        "empty positions":GOOD.replace("positions: line", "positions:"),
        "duplicate position dimension":GOOD.replace("positions: line", "positions: line line"),
        "extra cost column":GOOD.replace("0 7", "0 7 0"),
        "negative Ir":GOOD.replace("0 7", "0 -7"),
        "u64 overflow":GOOD.replace("0 7", "0 18446744073709551616"),
        "data after footer":GOOD+"0 0\n",
        "unknown body record":GOOD.replace("totals: 30", "unexpected_record\ntotals: 30"),
        "unknown compressed name":GOOD.replace("fn=(2)\n", "fn=(999)\n"),
        "rebound function ID":GOOD.replace("fn=(2)\n", "fn=(2) impostor\n"),
        "orphan cost no function":GOOD.replace("fn=(1) canon_assembly_cost::measure\n", ""),
        "dangling calls":GOOD.replace("fn=(3)\n0 12\ntotals: 30", "fn=(3)\n0 12\ncfn=(2)\ncalls=1 0\ntotals: 30"),
        "call no declared callee":GOOD.replace("cfn=(2) canon_assembly_cost::run_once\n", ""),
        "duplicate association no cost":GOOD.replace("calls=1 0\n0 23", "calls=1 0\ncalls=1 0\n0 23"),
        "entry inclusive mismatch":GOOD.replace("0 23", "0 24"),
        "outgoing inclusive mismatch":GOOD.replace("0 12\nfn=(3)", "0 13\nfn=(3)"),
        "deep callee body mismatch with whole total still coherent":GOOD.replace("fn=(3)\n0 12", "fn=(3)\n0 13").replace("totals: 30", "totals: 31"),
        "missing actual marker entry":GOOD.replace("fn=(2)\n", "fn=other_entry\n"),
        "foreign marker name":GOOD.replace(MARKER, "foreign::run_once"),
        "two measured API calls":GOOD.replace("cfn=(2) canon_assembly_cost::run_once\ncalls=1", "cfn=(2) canon_assembly_cost::run_once\ncalls=2"),
        "seventeen warmups counted":GOOD.replace("cfn=(2) canon_assembly_cost::run_once\ncalls=1", "cfn=(2) canon_assembly_cost::run_once\ncalls=17"),
        "inclusive cost on zero calls":GOOD.replace("calls=1 0\n0 23", "calls=0 0\n0 23"),
        "malformed target positions":GOOD.replace("calls=1 0\n0 23", "calls=1 0 1\n0 23"),
        "late events declaration":GOOD.replace("events: Ir\n", "").replace("0 7\n", "0 7\nevents: Ir\n", 1),
    }
    for name,text in text_cases.items():
        log = LOG.replace("30", "31") if name.startswith("deep callee") else LOG
        assert text != GOOD
        refuse(name, lambda text=text,log=log: parse(text,log))
    for name,log in [("empty Collected log", ""), ("wrong Collected total", LOG.replace("30", "29")),
                     ("foreign log PID", LOG.replace("42", "43")),
                     ("extra stderr PID", LOG+"==43== unexpected process\n"),
                     ("indented extra stderr PID", LOG+"  ==43== unexpected process\n"),
                     ("extra malformed Collected", LOG+"==42== Collected : malformed\n"),
                     ("duplicate Collected", LOG+"==42== Collected : 30\n")]:
        refuse(name, lambda log=log: parse(log=log))
    refuse("independent PID mismatch", lambda: parse(pid=43))
    refuse("independent ELF mismatch", lambda: parse(digest="d"*64))
    proof_cases = []
    for name,key,value in [("foreign static ELF","elfSha256","d"*64),
                           ("missing static nm","nmSha256",""),
                           ("normal-only static proof","instrumentedChains",[]),
                           ("missing actual symbols","runOnceSymbols",{})]:
        proof = copy.deepcopy(PROOF);proof[key] = value;proof_cases.append((name,proof))
    proof = copy.deepcopy(PROOF);proof['instrumentedChains'][0]['target'] = 999;proof_cases.append(("foreign actual callee address",proof))
    proof = copy.deepcopy(PROOF);proof['instrumentedChains'][0]['callAddress'] = 400;proof_cases.append(("call outside zero stop",proof))
    proof = copy.deepcopy(PROOF);proof['requestConstants']['VR_ZERO_STATS'] = 2;proof_cases.append(("stub request ABI",proof))
    for name,proof in proof_cases:
        refuse(name, lambda proof=proof: parse(proof=proof))

    requested = Path(sys.argv[1]) if len(sys.argv) == 2 else Path(tempfile.mkdtemp(prefix='vize-canon-counter-controls-'))
    if len(sys.argv) == 2:
        assert not requested.exists()
        requested.mkdir(parents=True)
    root = requested.resolve()
    (root/'counters').mkdir();(root/'commands').mkdir()
    data = root/'counters'/'one.callgrind'
    log = root/'commands'/'stderr.txt'
    proof = root/'proof.json'
    data.write_text(GOOD);log.write_text(LOG);proof.write_text(json.dumps(PROOF))
    files = lambda: counter.parse_files(data,log,proof,ELF)
    positive("actual regular files and raw SHA receipts", files)
    expected = {"counterSha256":counter.sha(data.read_bytes()),"stderrSha256":counter.sha(log.read_bytes()),"boundarySha256":counter.sha(proof.read_bytes())}
    assert all(files()[k] == v for k,v in expected.items())
    for suffix in [".43", ".part1", ".1", ".duplicate"]:
        extra = Path(str(data)+suffix);extra.write_text(GOOD)
        refuse("actual extra split/PID file " + suffix, files)
        extra.unlink()
    for name,path in [("counter",data),("stderr",log),("proof",proof)]:
        saved = path.read_bytes();target=root/(name+'-regular-target');target.write_bytes(saved)
        path.unlink();path.symlink_to(target)
        refuse("actual symlink " + name, files)
        path.unlink();path.write_bytes(saved)
    saved = data.read_bytes();data.unlink();os.mkfifo(data)
    refuse("actual FIFO refuses before opening", files)
    data.unlink();data.mkdir()
    refuse("actual directory instead of counter", files)
    data.rmdir()
    refuse("actual missing counter", files)
    data.write_bytes(saved)
    proof_saved=proof.read_bytes();proof.write_text('{"elfSha256":"'+ELF+'","elfSha256":"'+ELF+'"}')
    refuse("actual duplicate proof JSON keys", files)
    proof.write_bytes(proof_saved)
    data.write_bytes(b'\xff\n');refuse("actual invalid UTF8 counter",files);data.write_bytes(saved)
    argv = [sys.executable,'-B',counter.__file__,str(data),str(log),str(proof),ELF]
    cli = subprocess.run(argv,capture_output=True,timeout=10)
    (root/'cli-positive.stdout').write_bytes(cli.stdout)
    (root/'cli-positive.stderr').write_bytes(cli.stderr)
    assert cli.returncode == 0 and cli.stderr == b''
    positive("actual Python CLI matches controller argument order",lambda:json.loads(cli.stdout))
    bad_cli = subprocess.run([*argv,'43'],capture_output=True,timeout=10)
    (root/'cli-negative.stdout').write_bytes(bad_cli.stdout)
    (root/'cli-negative.stderr').write_bytes(bad_cli.stderr)
    assert bad_cli.returncode != 0 and bad_cli.stdout == b''
    results.append({'name':'actual Python CLI refuses foreign optional PID','state':'refused'})
    report = {"scope":"synthetic text/actual filesystem parser controls only; no real ELF, Valgrind/native/Cargo/build/performance execution", "results":results,
              "positive":sum(r['state']=='positive' for r in results), "refusals":sum(r['state']=='refused' for r in results),
              "counterSourceSha256":counter.sha(Path(counter.__file__).read_bytes()),
              "controlSourceSha256":counter.sha(Path(__file__).read_bytes()),
              "retained":str(root), "nativeInvocations":0}
    (root/'result.json').write_text(json.dumps(report,indent=2)+'\n')
    print(json.dumps({k:v for k,v in report.items() if k != 'results'},sort_keys=True))


if __name__ == '__main__':
    main()
