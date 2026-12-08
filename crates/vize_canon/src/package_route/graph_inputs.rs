//! Workspace graph files that invalidate a cached package route.
//!
//! These files are triggers only. The resolver never reads dependency choices
//! from a lockfile or workspace config; the installed links and package
//! manifests remain the resolution authority.

use std::path::{Path, PathBuf};

const GRAPH_INPUTS: &[&str] = &[
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "package-lock.json",
    "npm-shrinkwrap.json",
    "yarn.lock",
    "bun.lock",
    "bun.lockb",
    "bunfig.toml",
    ".pnp.cjs",
    ".pnp.data.json",
];

pub(super) fn collect(start: &Path, out: &mut Vec<PathBuf>) {
    for ancestor in start.ancestors() {
        out.extend(GRAPH_INPUTS.iter().map(|name| ancestor.join(name)));
    }
}

pub(super) fn is_large_lockfile(path: &Path) -> bool {
    path.file_name().is_some_and(|name| {
        matches!(
            name.to_str(),
            Some(
                "pnpm-lock.yaml"
                    | "package-lock.json"
                    | "npm-shrinkwrap.json"
                    | "yarn.lock"
                    | "bun.lock"
                    | "bun.lockb"
                    | ".pnp.data.json"
            )
        )
    })
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::{collect, is_large_lockfile};

    const EXPECTED_NAMES: [&str; 10] = [
        "pnpm-lock.yaml",
        "pnpm-workspace.yaml",
        "package-lock.json",
        "npm-shrinkwrap.json",
        "yarn.lock",
        "bun.lock",
        "bun.lockb",
        "bunfig.toml",
        ".pnp.cjs",
        ".pnp.data.json",
    ];

    #[test]
    fn graph_inputs_include_bun_config_at_every_ancestor() {
        let mut inputs = Vec::new();
        collect(Path::new("/workspace/app"), &mut inputs);
        let expected: Vec<PathBuf> = ["/workspace/app", "/workspace", "/"]
            .into_iter()
            .flat_map(|ancestor| {
                EXPECTED_NAMES
                    .into_iter()
                    .map(move |name| Path::new(ancestor).join(name))
            })
            .collect();
        assert_eq!(inputs, expected);
    }

    #[test]
    fn bun_config_is_not_a_large_lockfile() {
        let classified: Vec<(&str, bool)> = ["bunfig.toml", "pnpm-workspace.yaml", "bun.lock"]
            .into_iter()
            .map(|name| (name, is_large_lockfile(&Path::new("/workspace").join(name))))
            .collect();
        assert_eq!(
            classified,
            [
                ("bunfig.toml", false),
                ("pnpm-workspace.yaml", false),
                ("bun.lock", true),
            ]
        );
    }
}
