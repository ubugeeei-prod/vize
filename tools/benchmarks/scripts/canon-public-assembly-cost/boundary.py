"""Pure parser of retained actual nm/objdump/generated ABI bytes; no execution."""
import hashlib
import json
import pathlib
import re
import sys


def sha(data):
    return hashlib.sha256(data).hexdigest()


def bindings(text):
    block = re.search(r"pub enum VR_CallgrindClientRequest\s*\{([^}]+)\}", text)
    assert block, "actual rustified Callgrind enum missing"
    result = {}
    for name in ["VR_START_INSTRUMENTATION", "VR_ZERO_STATS", "VR_STOP_INSTRUMENTATION"]:
        found = re.findall(r"\b" + name + r"\s*=\s*(0x[0-9A-Fa-f_]+|[0-9_]+)\s*,", block[1])
        assert len(found) == 1, "missing/duplicate real ABI request"
        value = int(found[0].replace("_", ""), 0)
        assert value > 65535, "fallback/stub header request is not Callgrind ABI"
        result[name] = value
    assert len(set(result.values())) == 3
    return result


def inspect(symbols, assembly, abi=None):
    # Keep raw whole nm/objdump output. This selection proves a real call only;
    # it never selects or subtracts any frame from measured Ir totals.
    names = {}
    for line in symbols.splitlines():
        match = re.fullmatch(r"([0-9a-fA-F]+)\s+([0-9a-fA-F]+)\s+([tT])\s+(.+)", line.strip())
        if match and "canon_assembly_cost::run_once" in match[4]:
            assert int(match[2], 16) > 0
            names[int(match[1], 16)] = match[4]
    assert names, "actual optimized ELF has no run_once body"
    functions, current = [], None
    for line in assembly.splitlines():
        header = re.fullmatch(r"([0-9a-fA-F]+) <(.+)>:", line.strip())
        if header:
            current = {"address": int(header[1], 16), "name": header[2], "rows": []}
            functions.append(current)
        elif current is not None:
            instruction = re.match(r"\s*([0-9a-fA-F]+):\s+(.+)", line)
            if instruction:
                current["rows"].append((int(instruction[1], 16), instruction[2]))
    assert functions, "actual disassembly empty"
    bodies = {function["address"]: function for function in functions}
    assert all(address in bodies and bodies[address]["rows"] and bodies[address]["rows"][0][0] == address for address in names), "run_once entry body missing from actual disassembly"
    calls = []
    for function in functions:
        for index, (address, op) in enumerate(function["rows"]):
            call = re.match(r"callq?\s+(?:0x)?([0-9a-fA-F]+)\s+<(.+)>", op)
            if call and int(call[1], 16) in names:
                calls.append((function, index, address, int(call[1], 16)))
    assert calls, "actual optimized call to run_once missing"
    report = {"runOnceSymbols": names, "directCallAddresses": [c[2] for c in calls]}
    if abi is None:
        return report
    accepted = []
    for function, index, call_address, target in calls:
        rows = function["rows"]
        marks = {}
        for name, value in abi.items():
            # Real Rust client argument-array constants from actual generated
            # bindings, not guessed fallback enum ordinals or a docs version.
            marks[name] = [i for i, (_, op) in enumerate(rows)
                           if re.search(r"\$0x0*" + format(value, "x") + r"(?:,|\b)", op)]
        for start in marks["VR_START_INSTRUMENTATION"]:
            for zero in marks["VR_ZERO_STATS"]:
                for stop in marks["VR_STOP_INSTRUMENTATION"]:
                    if not (start < zero < index < stop):
                        continue
                    if index-zero > 40 or stop-index > 40:
                        continue
                    start_to_zero = rows[start:zero]
                    before = rows[zero:index]
                    call_to_stop = rows[index+1:stop]
                    after = rows[stop:stop+20]
                    if not any(re.search(r"xchg\w*\s+%rbx,%rbx", op) for _, op in start_to_zero):
                        continue
                    if any(re.match(r"(?:j\w+|retq?|callq?)\b", op) for _, op in call_to_stop):
                        continue
                    if any(re.match(r"(?:j\w+|retq?|callq?)\b", op) for _, op in before):
                        continue
                    # The inline x86_64 Valgrind request trap must actually
                    # follow zero's argument setup before the real call.
                    if not any(re.search(r"xchg\w*\s+%rbx,%rbx", op) for _, op in before):
                        continue
                    if not any(re.search(r"xchg\w*\s+%rbx,%rbx", op) for _, op in after):
                        continue
                    trap = next(i for i, (_, op) in enumerate(after) if re.search(r"xchg\w*\s+%rbx,%rbx", op))
                    if any(re.match(r"(?:j\w+|retq?|callq?)\b", op) for _, op in after[:trap]):
                        continue
                    accepted.append({"caller": function["name"], "startAddress": rows[start][0],
                                     "zeroAddress": rows[zero][0], "callAddress": call_address,
                                     "target": target, "stopAddress": rows[stop][0]})
    assert accepted, "no actual straight-line zero/request -> real call -> stop/request proof"
    report["instrumentedChains"] = accepted
    report["requestConstants"] = abi
    return report


def main():
    assert len(sys.argv) in [5, 6]
    elf, symbol_file, assembly_file, expected = map(str, sys.argv[1:5])
    actual_elf = pathlib.Path(elf).read_bytes()
    assert sha(actual_elf) == expected
    symbols = pathlib.Path(symbol_file).read_bytes()
    assembly = pathlib.Path(assembly_file).read_bytes()
    abi = None
    if len(sys.argv) == 6:
        abi = bindings(pathlib.Path(sys.argv[5]).read_text())
    result = inspect(symbols.decode(), assembly.decode(), abi)
    result.update(elfSha256=expected, nmSha256=sha(symbols), objdumpSha256=sha(assembly),
                  scope="actual retained ELF static call-boundary proof; no measured cost/frame filtering")
    print(json.dumps(result, sort_keys=True))


if __name__ == "__main__":
    main()
