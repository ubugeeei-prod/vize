//! The JavaScript runtime that Vize starts for project code: configs, style
//! preprocessors and the Tailwind worker.
//!
//! Node.js comes first. Bun runs the same modules on a machine without Node.js.

use std::{
    path::{Path, PathBuf},
    process::Command,
};

/// A runtime found on `PATH`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JsRuntime {
    program: PathBuf,
    bun: bool,
}

impl JsRuntime {
    /// `node` on `PATH`, then `bun` on `PATH`.
    pub fn find() -> Option<Self> {
        Self::find_with(|name| which::which(name).ok())
    }

    fn find_with(find: impl Fn(&str) -> Option<PathBuf>) -> Option<Self> {
        find("node")
            .map(|program| Self {
                program,
                bun: false,
            })
            .or_else(|| find("bun").map(|program| Self { program, bun: true }))
    }

    /// The found runtime, or plain `node`, whose start error then names it.
    pub fn find_or_node() -> Self {
        Self::find().unwrap_or_else(|| Self {
            program: PathBuf::from("node"),
            bun: false,
        })
    }

    pub fn program(&self) -> &Path {
        &self.program
    }

    /// A command for this runtime, before its script arguments.
    pub fn command(&self) -> Command {
        let mut command = Command::new(&self.program);
        if self.bun {
            // Without a node_modules directory Bun would download the packages
            // a script imports. A missing package has to stay an error.
            command.arg("--no-install");
        }
        command
    }
}

#[cfg(test)]
mod tests {
    use super::JsRuntime;
    use std::{
        ffi::OsStr,
        path::{Path, PathBuf},
    };

    fn found(names: &[&str]) -> Option<JsRuntime> {
        JsRuntime::find_with(|name| names.contains(&name).then(|| PathBuf::from(name)))
    }

    #[test]
    fn node_comes_before_bun() {
        let runtime = found(&["bun", "node"]).unwrap();
        assert_eq!(runtime.program(), Path::new("node"));
        assert_eq!(runtime.command().get_args().count(), 0);
    }

    #[test]
    fn bun_runs_scripts_without_node_and_installs_nothing() {
        let runtime = found(&["bun"]).unwrap();
        assert_eq!(runtime.program(), Path::new("bun"));
        let command = runtime.command();
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            [OsStr::new("--no-install")]
        );
    }

    #[test]
    fn no_runtime_is_not_an_answer() {
        assert_eq!(found(&[]), None);
    }
}
