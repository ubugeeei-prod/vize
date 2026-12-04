//! Keep frozen provider evidence separate from the modular library dependency graph.
use crate::support;

pub(super) fn before_source_distribution(path: &str, body: &[u8]) -> Option<Vec<u8>> {
    let application = super::application_sources::before_application_sources(path, body);
    let body = application.as_deref().unwrap_or(body);
    let (current, previous) = match path {
        "pnpm-lock.yaml" => (
            "90b83e6b5324aa048614ab3b4eb5eba6de5e91a5589e778f96c4d5ebd472e6cf",
            "85daf9f5074413ddfceadb2bbeb71cf222da8509525eb08f9188fb32320f139c",
        ),
        "pnpm-workspace.yaml" => (
            "e46a17b41faf7b2ee5c42f883e0bb77977365e6d7470c716bfb51faac32664ea",
            "948ecdeddca205c2f2c44f8069ae1999d65cd8c2d5ce89019590c7ad442b2cde",
        ),
        "tools/package.json" => (
            "5bd656017883617836e849cf28b9a1de2c3fcfa3c5e01a11b58f633ccce3e159",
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
