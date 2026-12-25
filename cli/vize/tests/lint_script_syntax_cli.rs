#![cfg(test)]
#![expect(clippy::disallowed_types, reason = "fixtures use std strings")]

use std::{fs, process::Command};

/// The printed text without its terminal colors.
fn plain(colored: &str) -> String {
    let mut out = String::new();
    let mut chars = colored.chars();
    while let Some(char) = chars.next() {
        if char == '\u{1b}' {
            chars.by_ref().find(|char| *char == 'm');
        } else {
            out.push(char);
        }
    }
    out
}

#[test]
fn a_script_syntax_error_fails_the_run_under_its_own_rule_name() {
    let project = tempfile::tempdir().unwrap();
    fs::write(
        project.path().join("App.vue"),
        "<script setup lang=\"ts\">\nconst count: number = ;\n</script>\n\n<template>\n  <p>{{ count }}</p>\n</template>\n",
    )
    .unwrap();
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(project.path())
        .args(["lint", "--no-config", "App.vue"])
        .output()
        .unwrap();
    let printed = plain(&String::from_utf8(output.stdout).unwrap());
    let shown: Vec<_> = printed
        .lines()
        .map(str::trim)
        .filter(|line| line.contains("[vize:") || line.contains("App.vue:"))
        .collect();
    assert_eq!(
        shown,
        [
            "× [vize:parser/script] Unexpected token",
            "╭─[App.vue:2:23]"
        ]
    );
    assert_eq!(output.status.code(), Some(1));
}
