"""Synthetic static-boundary parser controls; never physical/native proof."""
import copy
import importlib.util
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
module = importlib.util.spec_from_file_location("boundary", HERE / "boundary.py")
boundary = importlib.util.module_from_spec(module)
module.loader.exec_module(boundary)
SYMBOLS = "0000000000000200 0000000000000010 t canon_assembly_cost::run_once\n"
ASSEMBLY = """0000000000000100 <canon_assembly_cost::measure>:
100: movq $0x43540004,0x0(%rsp)
104: rol $0x3,%rdi
108: xchg %rbx,%rbx
10c: movq $0x43540001,0x0(%rsp)
110: rol $0x3,%rdi
114: xchg %rbx,%rbx
118: call 200 <canon_assembly_cost::run_once>
11c: mov %rax,%rcx
120: movq $0x43540005,0x0(%rsp)
124: rol $0x3,%rdi
128: xchg %rbx,%rbx
12c: ret
0000000000000200 <canon_assembly_cost::run_once>:
200: push %rbp
204: call 300 <assemble_diagnostics>
208: pop %rbp
20c: ret
"""
BINDINGS = """pub enum VR_CallgrindClientRequest {
 VR_START_INSTRUMENTATION = 0x43540004,
 VR_ZERO_STATS = 0x43540001,
 VR_STOP_INSTRUMENTATION = 0x43540005,
} """
abi = boundary.bindings(BINDINGS)
assert boundary.inspect(SYMBOLS, ASSEMBLY)["directCallAddresses"] == [0x118]
proof = boundary.inspect(SYMBOLS, ASSEMBLY, abi)
assert len(proof["instrumentedChains"]) == 1
positive, refused = 2, []


def refuse(name, routine):
    try:
        routine()
    except (AssertionError, ValueError, StopIteration):
        refused.append(name)
    else:
        raise AssertionError("invalid boundary admitted: " + name)


for name, symbols, assembly in [
    ("absent-helper", "", ASSEMBLY),
    ("zero-size-helper", SYMBOLS.replace("0000000000000010", "0000000000000000"), ASSEMBLY),
    ("private-filter-substitution", SYMBOLS.replace("run_once", "leading_directive"), ASSEMBLY),
    ("wrong-helper-address", SYMBOLS.replace("0000000000000200", "0000000000000220"), ASSEMBLY),
    ("absent-real-call", SYMBOLS, ASSEMBLY.replace("call 200 <canon_assembly_cost::run_once>", "nop")),
    ("indirect-call-unproven", SYMBOLS, ASSEMBLY.replace("call 200 <canon_assembly_cost::run_once>", "call *%rax")),
    ("helper-body-missing", SYMBOLS, ASSEMBLY.split("0000000000000200")[0]),
    ("start-request-missing", SYMBOLS, ASSEMBLY.replace("$0x43540004", "$0x0")),
    ("zero-request-missing", SYMBOLS, ASSEMBLY.replace("$0x43540001", "$0x0")),
    ("stop-request-missing", SYMBOLS, ASSEMBLY.replace("$0x43540005", "$0x0")),
    ("call-before-zero", SYMBOLS, ASSEMBLY.replace("10c: movq $0x43540001,0x0(%rsp)", "10c: nop").replace("11c: mov %rax,%rcx", "11c: movq $0x43540001,0x0(%rsp)")),
    ("stop-before-call", SYMBOLS, ASSEMBLY.replace("$0x43540001", "$0x43540005").replace("$0x43540005,0x0(%rsp)\n124", "$0x43540001,0x0(%rsp)\n124")),
    ("branch-before-call", SYMBOLS, ASSEMBLY.replace("110: rol $0x3,%rdi", "110: jne 200 <canon_assembly_cost::run_once>")),
    ("extra-call-before-boundary", SYMBOLS, ASSEMBLY.replace("110: rol $0x3,%rdi", "110: call 400 <private_helper>")),
    ("branch-after-call", SYMBOLS, ASSEMBLY.replace("11c: mov %rax,%rcx", "11c: je 300 <assemble_diagnostics>")),
    ("branch-before-stop-trap", SYMBOLS, ASSEMBLY.replace("124: rol $0x3,%rdi", "124: je 300 <assemble_diagnostics>")),
    ("no-start-trap", SYMBOLS, ASSEMBLY.replace("108: xchg %rbx,%rbx", "108: nop")),
    ("no-zero-trap", SYMBOLS, ASSEMBLY.replace("114: xchg %rbx,%rbx", "114: nop")),
    ("no-stop-trap", SYMBOLS, ASSEMBLY.replace("128: xchg %rbx,%rbx", "128: nop")),
]:
    refuse(name, lambda s=symbols, a=assembly: boundary.inspect(s, a, abi))
for name, value in [
    ("stub-header", BINDINGS.replace("0x43540004", "4")),
    ("missing-enum", BINDINGS.replace("VR_CallgrindClientRequest", "Other")),
    ("duplicate-zero", BINDINGS.replace(" VR_ZERO_STATS =", " VR_ZERO_STATS = 0x43540001,\n VR_ZERO_STATS =")),
    ("duplicate-request-values", BINDINGS.replace("0x43540005", "0x43540004")),
]:
    refuse(name, lambda text=value: boundary.bindings(text))
assert len(refused) == 23
print(f"Boundary source/parser controls: {positive} positive + {len(refused)} refusal PASS; physical native proof 0")
