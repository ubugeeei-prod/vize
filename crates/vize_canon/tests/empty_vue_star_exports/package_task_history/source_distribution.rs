//! Keep frozen provider evidence separate from the modular library dependency graph.
use crate::support;

pub(super) fn before_source_distribution(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    let (current, previous) = match path {
        "pnpm-lock.yaml" => (
            "437712e5123cb7d08f58b9f97f26d4a69b953d94a7884e47e24ec0605d3dc795",
            "85daf9f5074413ddfceadb2bbeb71cf222da8509525eb08f9188fb32320f139c",
        ),
        "pnpm-workspace.yaml" => (
            "2ad6825982fe5715666b9586c392964d0085dd2c79f5d781fb4e28d0885f1796",
            "948ecdeddca205c2f2c44f8069ae1999d65cd8c2d5ce89019590c7ad442b2cde",
        ),
        "tools/package.json" => (
            "045c9c843c7124c83b013f6f959453c6fa27a6858112acbecb91c60057b2c0ba",
            "1271754ca9c16c7b46d9b611de103d858874115a82774c2e3a042de5c1b98ea0",
        ),
        _ => return None,
    };
    if support::hash(body) != current {
        return None;
    }
    let predecessor = if path == "tools/package.json" {
        support::repository()
            .join("tests/_fixtures/byte-custody")
            .join(path)
    } else {
        support::repository()
            .join("tests/_fixtures/tooling/modular-lib-dependencies")
            .join(format!("{path}.before.txt"))
    };
    let bytes = std::fs::read(predecessor).ok()?;
    (support::hash(&bytes) == previous).then_some(bytes)
}

/// Read a dependency owner while preserving its exact reviewed predecessor.
pub(crate) fn read_dependency_owner(path: &str) -> std::io::Result<Vec<u8>> {
    let bytes = std::fs::read(support::repository().join(path))?;
    Ok(before_source_distribution(path, &bytes).unwrap_or(bytes))
}
