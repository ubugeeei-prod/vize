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
        _ => return None,
    };
    if support::hash(body) != current {
        return None;
    }
    let bytes = std::fs::read(
        support::repository()
            .join("tests/_fixtures/tooling/modular-lib-dependencies")
            .join(format!("{path}.before.txt")),
    )
    .ok()?;
    (support::hash(&bytes) == previous).then_some(bytes)
}
