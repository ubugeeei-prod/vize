"""Plan a diagnostic rustc replay without executing a shell or changing metadata."""
import json
import os
import re
import shlex
import sys


def replay_plan(command, source_root, output_dir):
    command = command.strip()
    assert command.startswith("Running `") and command.endswith("`"), "incomplete Cargo command"
    words = shlex.split(command[len("Running `"):-1], posix=True)
    environment = {}
    while words and re.match(r"^[A-Za-z_][A-Za-z0-9_]*=", words[0]):
        name, value = words.pop(0).split("=", 1)
        assert name not in environment, "duplicate rustc environment key"
        assert name.startswith("CARGO_PKG_") or name in {
            "CARGO", "CARGO_CRATE_NAME", "CARGO_MANIFEST_DIR", "CARGO_MANIFEST_PATH",
            "CARGO_PRIMARY_PACKAGE", "CARGO_SBOM_PATH", "CLIPPY_CONF_DIR",
            "LD_LIBRARY_PATH", "DYLD_FALLBACK_LIBRARY_PATH", "OUT_DIR",
        }, "unexpected rustc environment key"
        environment[name] = value
    assert words and os.path.basename(words[0]) == "rustc", "not the actual rustc command"
    executable, original = words[0], words[1:]
    assert os.path.isabs(source_root) and os.path.normpath(source_root) == source_root
    manifest = os.path.join(source_root, "crates/vize")
    assert environment.get("CARGO_CRATE_NAME") == "vize"
    assert environment.get("CARGO_MANIFEST_DIR") == manifest
    assert environment.get("CARGO_MANIFEST_PATH") == os.path.join(manifest, "Cargo.toml")
    assert environment.get("CARGO_PKG_NAME") == "vize"
    assert original.count("--crate-name") == 1 and original[original.index("--crate-name") + 1] == "vize"
    assert original.count("--test") == 1, "not the actual library test"
    assert sum(arg in {"crates/vize/src/lib.rs", os.path.join(manifest, "src/lib.rs")} for arg in original) == 1
    assert original.count("--out-dir") == 1
    out_index = original.index("--out-dir") + 1
    assert out_index < len(original)
    assert os.path.isabs(output_dir) and os.path.normpath(output_dir) == output_dir
    assert os.path.commonpath([source_root, output_dir]) != source_root, "diagnostic output inside source"
    assert output_dir != original[out_index], "diagnostic output overwrites measured output"

    def codegen(name):
        positions = []
        for index, value in enumerate(original):
            if value == "-C" and index + 1 < len(original) and original[index + 1].startswith(name + "="):
                positions.append((index + 1, ""))
            elif value.startswith("-C" + name + "="):
                positions.append((index, "-C"))
        assert len(positions) == 1, "missing or repeated rustc codegen option"
        index, prefix = positions[0]
        return index, prefix, original[index][len(prefix + name + "="):]

    metadata_index, _, metadata = codegen("metadata")
    assert re.fullmatch(r"[a-f0-9]{16}", metadata), "foreign rustc metadata"
    strip_index, prefix, strip = codegen("strip")
    assert strip == "symbols", "measured executable was not the original stripped recipe"
    arguments = list(original)
    arguments[out_index] = output_dir
    arguments[strip_index] = prefix + "strip=none"
    assert arguments[metadata_index] == original[metadata_index], "metadata changed"
    assert [index for index, pair in enumerate(zip(original, arguments)) if pair[0] != pair[1]] == sorted([out_index, strip_index])
    return {
        "executable": executable,
        "originalArguments": original,
        "arguments": arguments,
        "environment": environment,
        "metadata": metadata,
        "changes": ["strip=symbols -> strip=none", "fresh diagnostic --out-dir"],
    }


if __name__ == "__main__":
    with open(sys.argv[1], encoding="utf-8") as source:
        command = json.load(source)
    print(json.dumps(replay_plan(command, sys.argv[2], sys.argv[3]), indent=2))
