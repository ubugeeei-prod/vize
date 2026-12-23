//! Program sources reached through a link inside their project.
//!
//! TypeScript keeps the authored path of a source it selects through a linked
//! directory or file, and resolves that source's relative imports from there.
//! Only a package found under `node_modules` takes its physical path.

use std::path::{Component, Path, PathBuf};

use crate::path::canonicalize_non_verbatim;

/// The links a program's selected sources cross. A path below one of them
/// keeps its authored spelling; every other path has its physical one.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LinkedSources {
    /// Links below a physical project directory, spelled as authored.
    links: Vec<PathBuf>,
}

impl LinkedSources {
    #[inline]
    pub fn is_empty(&self) -> bool {
        self.links.is_empty()
    }

    /// Record the first link `source` crosses below the directory it shares
    /// with `project_root`. Links above that directory only spell the
    /// environment, such as a linked home or temporary directory.
    pub fn record(&mut self, project_root: &Path, source: &Path) {
        let shared: PathBuf = project_root
            .components()
            .zip(source.components())
            .take_while(|(root, source)| root == source)
            .map(|(component, _)| component)
            .collect();
        let Ok(below) = source.strip_prefix(&shared) else {
            return;
        };
        if shared.as_os_str().is_empty() || crosses_packages(below) {
            return;
        }
        let physical = canonicalize_non_verbatim(&shared);
        let mut authored = physical.clone();
        for component in below.components() {
            authored.push(component);
            if authored
                .symlink_metadata()
                .is_ok_and(|metadata| metadata.is_symlink())
            {
                if !crosses_packages(&canonicalize_non_verbatim(&authored))
                    && !self.links.contains(&authored)
                {
                    self.links.push(authored);
                }
                return;
            }
        }
    }

    /// The path that identifies `path` in the program: its authored spelling
    /// below a recorded link, otherwise its physical one.
    #[inline]
    pub fn identity(&self, path: &Path) -> PathBuf {
        if self.links.is_empty() {
            return canonicalize_non_verbatim(path);
        }
        self.linked_identity(path)
    }

    /// Whether `path` lies below a recorded link and identifies itself.
    #[inline]
    pub fn keeps(&self, path: &Path) -> bool {
        self.links.iter().any(|link| {
            path.strip_prefix(link)
                .is_ok_and(|below| !crosses_packages(below))
        })
    }

    fn linked_identity(&self, path: &Path) -> PathBuf {
        let authored = normalize_lexically(path);
        if self.keeps(&authored) {
            authored
        } else {
            canonicalize_non_verbatim(path)
        }
    }
}

/// Join a relative module specifier the way TypeScript does: `..` removes the
/// last authored directory. The filesystem would leave a linked directory
/// through its target instead.
pub fn join_specifier(directory: &Path, specifier: &str) -> PathBuf {
    // A final `..` names a directory module, so it keeps its own spelling.
    if !specifier.contains("../") || specifier.ends_with("..") {
        // Without `./`, a sibling has the spelling `../` gives it, so caches
        // keyed by path compare the two byte for byte.
        let sibling = specifier
            .strip_prefix("./")
            .filter(|name| !name.is_empty() && !name.starts_with(['.', '/']));
        return directory.join(sibling.unwrap_or(specifier));
    }
    leave_parents(directory, specifier)
        .unwrap_or_else(|| normalize_lexically(&directory.join(specifier)))
}

/// `../../name` from a directory spelled without `..`, the usual case,
/// without rebuilding the path component by component.
fn leave_parents(directory: &Path, specifier: &str) -> Option<PathBuf> {
    if directory.to_str()?.contains("..") {
        return None;
    }
    let mut directory = directory;
    let mut rest = specifier;
    while let Some(outer) = rest.strip_prefix("../") {
        directory = directory.parent()?;
        rest = outer;
    }
    (!rest.starts_with('/') && !rest.contains("../")).then(|| directory.join(rest))
}

fn normalize_lexically(path: &Path) -> PathBuf {
    let mut normalized = PathBuf::with_capacity(path.as_os_str().len());
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if !normalized.pop() && !normalized.has_root() {
                    normalized.push("..");
                }
            }
            component => normalized.push(component),
        }
    }
    normalized
}

fn crosses_packages(path: &Path) -> bool {
    path.components()
        .any(|component| component.as_os_str() == "node_modules")
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    use super::{LinkedSources, join_specifier};

    #[test]
    fn parent_segments_leave_the_authored_directory() {
        let directory = Path::new("/project/src/a");
        for (specifier, expected) in [
            ("./value", "/project/src/a/value"),
            ("./.value", "/project/src/a/./.value"),
            (".//value", "/project/src/a/.//value"),
            ("../value", "/project/src/value"),
            ("../../lib/value", "/project/lib/value"),
            ("..//value", "/project/src/value"),
            ("./../b/../value", "/project/src/value"),
            ("../../../../value", "/value"),
            ("..", "/project/src/a/.."),
        ] {
            assert_eq!(
                join_specifier(directory, specifier).as_os_str(),
                PathBuf::from(expected).as_os_str(),
                "{specifier}"
            );
        }
    }

    #[cfg(unix)]
    #[test]
    fn only_links_inside_the_project_keep_their_authored_path() {
        use std::os::unix::fs::symlink;

        let case = tempfile::tempdir().unwrap();
        let physical = case.path().canonicalize().unwrap();
        for directory in ["app/src", "app/node_modules", "shared", "store/pkg"] {
            std::fs::create_dir_all(physical.join(directory)).unwrap();
        }
        for file in ["app/src/plain.ts", "shared/main.ts", "store/pkg/index.ts"] {
            std::fs::write(physical.join(file), "export {};").unwrap();
        }
        symlink(physical.join("shared"), physical.join("app/src/a")).unwrap();
        symlink(
            physical.join("store/pkg"),
            physical.join("app/node_modules/pkg"),
        )
        .unwrap();
        symlink(physical.join("app"), physical.join("alias")).unwrap();

        let app = physical.join("app");
        let mut linked = LinkedSources::default();
        linked.record(&app, &app.join("src/plain.ts"));
        linked.record(&app, &app.join("node_modules/pkg/index.ts"));
        assert!(linked.is_empty());
        // The project itself can be spelled through a link.
        linked.record(
            &physical.join("alias"),
            &physical.join("alias/src/a/main.ts"),
        );
        linked.record(&app, &app.join("src/a/main.ts"));

        assert_eq!(linked.links, [app.join("src/a")]);
        assert_eq!(
            linked.identity(&app.join("src/b/../a/main.ts")),
            app.join("src/a/main.ts")
        );
        for (path, identity) in [
            ("shared/main.ts", "shared/main.ts"),
            ("app/node_modules/pkg/index.ts", "store/pkg/index.ts"),
            ("alias/src/plain.ts", "app/src/plain.ts"),
        ] {
            assert_eq!(
                linked.identity(&physical.join(path)),
                physical.join(identity)
            );
        }
    }
}
