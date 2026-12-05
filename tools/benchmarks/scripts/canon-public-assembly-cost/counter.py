"""Whole Callgrind Ir plus actual-ELF call-boundary correspondence.

No function/frame cost is selected, subtracted or excluded. The run_once
markers only authenticate the already source/static-ELF-proved call window.
Format reference: https://valgrind.org/docs/manual/cl-format.html
"""
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys


# Verbatim owning e3afc210 options-original-program/observe.py law. Keep its
# complete header/exclusive-body/footer/Collected equality as an independent
# reconciliation, including the exclusion of inclusive association rows from
# the exclusive sum (never an exclusion of executed instructions).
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


def sha(data):
    return hashlib.sha256(data).hexdigest()


def unsigned(value):
    assert re.fullmatch(r"(?:0x[0-9a-fA-F]+|[0-9]+)", value), "malformed unsigned counter"
    number = int(value, 16 if value.startswith("0x") else 10)
    assert 0 <= number <= (1 << 64) - 1, "counter exceeds u64"
    return number


def one_header(content, key, required=True):
    values = re.findall(r"^" + re.escape(key) + r":\s*([^\n]*)$", content, re.M)
    assert (len(values) == 1 if required else len(values) <= 1), "missing/duplicate " + key
    return values[0].strip() if values else None


def boundary_names(proof, expected_elf_sha256):
    assert re.fullmatch(r"[0-9a-f]{64}", expected_elf_sha256), "invalid expected ELF digest"
    assert isinstance(proof, dict), "malformed static boundary proof"
    assert proof.get("elfSha256") == expected_elf_sha256, "counter has foreign boundary ELF"
    for key in ["nmSha256", "objdumpSha256"]:
        assert re.fullmatch(r"[0-9a-f]{64}", proof.get(key, "")), "missing static boundary bytes"
    symbols = proof.get("runOnceSymbols")
    chains = proof.get("instrumentedChains")
    assert isinstance(symbols, dict) and symbols and isinstance(chains, list) and chains, "missing actual instrumented boundary"
    names = {}
    for address, name in symbols.items():
        address = str(address)
        assert re.fullmatch(r"[0-9]+", address) and int(address) > 0
        assert isinstance(name, str) and "canon_assembly_cost::run_once" in name
        names[int(address)] = name
    requests = proof.get("requestConstants", {})
    assert set(requests) == {"VR_START_INSTRUMENTATION", "VR_ZERO_STATS", "VR_STOP_INSTRUMENTATION"}
    assert all(type(v) is int and v > 65535 for v in requests.values()), "stub request ABI"
    assert len(set(requests.values())) == 3
    targets = set()
    for chain in chains:
        ordered = [chain[k] for k in ["startAddress", "zeroAddress", "callAddress", "stopAddress"]]
        assert all(type(v) is int and v > 0 for v in ordered)
        assert ordered == sorted(set(ordered)), "unordered actual instrumented chain"
        assert type(chain["target"]) is int and chain["target"] in names
        assert isinstance(chain.get("caller"), str) and chain["caller"]
        assert chain["callAddress"] in proof.get("directCallAddresses", []), "foreign call address"
        targets.add(names[chain["target"]])
    return targets


def parse_counter(content, stderr, proof, expected_elf_sha256, expected_pid=None):
    assert isinstance(content, str) and content.endswith("\n") and "\r" not in content and "\0" not in content, "incomplete/noncanonical counter bytes"
    assert isinstance(stderr, str) and "\r" not in stderr and "\0" not in stderr
    try:
        count = instructions(content, stderr)
    except (ValueError, IndexError) as error:
        raise AssertionError("malformed owning counter evidence") from error
    assert count <= (1 << 64) - 1
    positions = one_header(content, "positions").split()
    assert positions and positions == [p for p in ["instr", "bb", "line"] if p in positions], "unsupported/duplicate position declaration"
    pid_text = one_header(content, "pid")
    assert re.fullmatch(r"[0-9]+", pid_text) and int(pid_text) > 0
    pid = int(pid_text)
    assert one_header(content, "part") == "1", "split or unexpected dump part"
    thread = one_header(content, "thread", False)
    assert thread in [None, "1"], "split/non-main-thread dump"
    if expected_pid is not None:
        assert type(expected_pid) is int and expected_pid > 0 and pid == expected_pid, "foreign guest PID"
    log_pids = {int(p) for p in re.findall(r"^[ \t]*(?:==|--)([0-9]+)(?:==|--)", stderr, re.M)}
    collected = re.findall(r"^==([0-9]+)== Collected :\s+([0-9 ]+)$", stderr, re.M)
    collected_lines = [line for line in stderr.splitlines() if "Collected" in line]
    assert log_pids == {pid} and len(collected) == len(collected_lines) == 1 and int(collected[0][0]) == pid, "mixed/extra-PID or malformed Collected log"
    marker_names = boundary_names(proof, expected_elf_sha256)
    dictionaries = {"function": {}, "file": {}, "object": {}}
    namespaces = {"fn":"function", "cfn":"function", "fl":"file", "fi":"file", "fe":"file", "cfl":"file", "cfi":"file", "ob":"object", "cob":"object"}
    def name_value(kind, value):
        assert value and value == value.strip(), "empty/noncanonical position name"
        compressed = re.fullmatch(r"\(([0-9]+)\)(?: (.+))?", value)
        if not compressed:
            return value
        identifier, definition = compressed.groups()
        dictionary = dictionaries[namespaces[kind]]
        if definition is not None:
            assert identifier not in dictionary or dictionary[identifier] == definition, "rebound name compression ID"
            dictionary[identifier] = definition
        assert identifier in dictionary, "unknown compressed name ID"
        return dictionary[identifier]
    def subpositions(values):
        assert len(values) == len(positions), "malformed position width"
        assert all(re.fullmatch(r"(?:\*|[+-]?(?:0x[0-9a-fA-F]+|[0-9]+))", p) for p in values), "malformed position"
    headers = {"version", "creator", "pid", "cmd", "part", "thread", "desc", "event", "positions", "events", "summary"}
    function, callee, pending = None, None, None
    self_costs, edges = {}, []
    body_started, ended, cost_rows = False, False, 0
    for line in content.splitlines():
        # Callgrind's producer emits trailing spaces on calls= records. The
        # raw bytes/hashes and owning reconciliation above remain unchanged.
        raw = line.rstrip(" \t")
        if not raw or raw.startswith("#"):
            continue
        assert raw == raw.lstrip(), "noncanonical counter line indentation"
        if raw.startswith("totals:"):
            assert pending is None and not ended
            ended = True
            continue
        assert not ended, "data after terminal totals"
        header = re.fullmatch(r"([A-Za-z]+):\s*(.*)", raw)
        if header:
            assert pending is None and not body_started and header[1] in headers, "unexpected/late counter header"
            if header[1] in ["version", "creator", "cmd"]:
                one_header(content, header[1])
            if header[1] == "version":
                assert header[2] == "1"
            continue
        spec = re.fullmatch(r"([a-z]+)=(.*)", raw)
        if spec and spec[1] in namespaces:
            assert pending is None, "missing inclusive cost immediately after calls"
            kind, value = spec.groups()
            resolved = name_value(kind, value)
            if kind == "fn":
                function, callee = resolved, None
                self_costs.setdefault(function, 0)
            elif kind == "cfn":
                callee = resolved
            continue
        if spec and spec[1] in ["calls", "jump", "jcnd"]:
            assert pending is None and function is not None
            fields = spec[2].split()
            width = 2 if spec[1] == "jcnd" else 1
            assert len(fields) == len(positions) + width
            numbers = [unsigned(v) for v in fields[:width]]
            subpositions(fields[width:])
            body_started = True
            if spec[1] == "calls":
                assert callee is not None, "call has no declared callee"
                pending = {"caller":function, "callee":callee, "calls":numbers[0]}
            elif spec[1] == "jcnd":
                assert numbers[1] <= numbers[0]
            continue
        assert raw[0] in "*+-0123456789", "unknown counter record"
        assert function is not None, "cost outside a function entry"
        fields = raw.split()
        assert len(positions) <= len(fields) <= len(positions) + 1, "extra/missing Ir cost columns"
        subpositions(fields[:len(positions)])
        # Single-event format permits an omitted zero. Actual Ir cost counters
        # must be decimal, matching the unchanged owning reconciliation.
        assert len(fields) == len(positions) or re.fullmatch(r"[0-9]+", fields[-1]), "malformed/negative Ir"
        cost = unsigned(fields[-1]) if len(fields) > len(positions) else 0
        if pending is None:
            self_costs[function] += cost
        else:
            assert pending["calls"] > 0 or cost == 0, "cost on zero calls"
            edges.append({**pending, "inclusiveIr":cost})
            pending = None
        cost_rows += 1
        body_started = True
    assert ended and pending is None and cost_rows > 0
    assert sum(self_costs.values()) == count, "strict whole body/footer mismatch"
    # Calls carry inclusive costs; they must reconcile with the complete
    # callee bodies and all their outgoing calls. This also balances recursive
    # associations: both sides include the recursive edge, without subtracting
    # it from the reported whole exclusive Ir. Window-active roots with no
    # incoming association have no asserted incoming cost to reconcile.
    incoming, outgoing_costs = {}, {}
    for edge in edges:
        incoming[edge["callee"]] = incoming.get(edge["callee"], 0) + edge["inclusiveIr"]
        outgoing_costs[edge["caller"]] = outgoing_costs.get(edge["caller"], 0) + edge["inclusiveIr"]
    for name, cost in incoming.items():
        assert cost == self_costs.get(name, 0) + outgoing_costs.get(name, 0), "inclusive/callee body mismatch"
    observed = marker_names.intersection(self_costs)
    assert observed and sum(self_costs[n] for n in observed) > 0, "actual ELF run_once entry cost missing"
    entries = [edge for edge in edges if edge["callee"] in marker_names and edge["calls"] > 0]
    assert len(entries) == 1 and entries[0]["calls"] == 1, "missing/duplicate measured run_once callee marker"
    assert entries[0]["caller"] not in marker_names, "recursive measurement marker"
    outgoing = [edge for edge in edges if edge["caller"] in observed]
    assert not any(edge["callee"] in marker_names for edge in outgoing), "recursive/split marker body"
    entry_exclusive = sum(self_costs[n] for n in observed)
    outgoing_inclusive = sum(edge["inclusiveIr"] for edge in outgoing)
    assert 0 < entries[0]["inclusiveIr"] == entry_exclusive + outgoing_inclusive <= count, "run_once inclusive/body correspondence mismatch"
    return {"count":count, "pid":pid, "part":1, "wholeExclusiveIr":count,
            "elfSha256":expected_elf_sha256, "runOnceNames":sorted(observed),
            "runOnceEntryExclusiveIr":entry_exclusive,
            "runOnceOutgoingInclusiveIr":outgoing_inclusive,
            "runOnceCalleeInclusiveIr":entries[0]["inclusiveIr"],
            "runOnceCalleeCalls":1, "costRows":cost_rows,
            "scope":"whole unfiltered Ir; marker correspondence only, no frame subtraction"}


def regular_bytes(path):
    path = Path(path)
    before = path.lstat()
    assert stat.S_ISREG(before.st_mode), "missing/nonregular/symlink counter input"
    descriptor = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        opened = os.fstat(descriptor)
        assert (opened.st_dev, opened.st_ino) == (before.st_dev, before.st_ino)
        with os.fdopen(descriptor, "rb", closefd=False) as stream:
            data = stream.read()
        after = os.fstat(descriptor)
        final = path.lstat()
        identity = lambda s: (s.st_dev, s.st_ino, s.st_size, s.st_mtime_ns, s.st_mode)
        assert identity(before) == identity(after) == identity(final), "counter input changed while read"
        assert len(data) == before.st_size
        return data
    finally:
        os.close(descriptor)


def unique_object(pairs):
    value = {}
    for key, item in pairs:
        assert key not in value, "duplicate proof JSON key"
        value[key] = item
    return value


def parse_files(counter, stderr, boundary, expected_elf_sha256, expected_pid=None):
    counter = Path(counter)
    siblings = [p for p in counter.parent.iterdir() if p.name.startswith(counter.name)]
    assert len(siblings) == 1 and siblings[0] == counter, "missing/extra split or PID counter output"
    raw, log, binding = map(regular_bytes, [counter, stderr, boundary])
    proof = json.loads(binding, object_pairs_hook=unique_object,
                       parse_constant=lambda value: (_ for _ in ()).throw(AssertionError("nonfinite proof JSON")))
    result = parse_counter(raw.decode(), log.decode(), proof, expected_elf_sha256, expected_pid)
    result.update(counterSha256=sha(raw), stderrSha256=sha(log), boundarySha256=sha(binding))
    return result


if __name__ == "__main__":
    assert len(sys.argv) in [5, 6], "counter.py EXACT_COUNTER STDERR BOUNDARY_JSON EXPECTED_ELF_SHA256 [EXPECTED_PID]"
    pid = int(sys.argv[5]) if len(sys.argv) == 6 else None
    print(json.dumps(parse_files(*sys.argv[1:5], expected_pid=pid), sort_keys=True))
