//! Formatting unquoted slash values keeps complete public compiler outputs.
#![cfg(feature = "glyph")]

use std::{fs, path::Path, process::Command};

const CASES: [(&str, &str); 5] = [
    (
        include_str!(
            "../../../tests/_fixtures/differential/formatter/sfc-unquoted-attribute-slashes/App.vue.txt"
        ),
        include_str!(
            "../../../tests/_fixtures/differential/formatter/sfc-unquoted-attribute-slashes/reference.expected.txt"
        ),
    ),
    (
        "<template><img src=/icons/add.svg></template>",
        "<template>\n  <img src=\"/icons/add.svg\">\n</template>\n",
    ),
    (
        "<template><Comp :pattern=/a/.test(value) /></template>",
        "<template>\n  <Comp :pattern=\"/a/.test(value)\" />\n</template>\n",
    ),
    (
        "<template><a href=/docs/>hello</a></template>",
        "<template>\n  <a href=\"/docs/\">hello</a>\n</template>\n",
    ),
    (
        "<template><Comp path=/docs /></template>",
        "<template>\n  <Comp path=\"/docs\" />\n</template>\n",
    ),
];

#[test]
fn formatting_unquoted_slashes_preserves_complete_compiled_modules() {
    for (source, formatted) in CASES {
        let project = tempfile::tempdir().unwrap();
        fs::write(project.path().join("App.vue"), source).unwrap();
        build(project.path(), "before");
        assert_eq!(
            fs::read(project.path().join("App.vue")).unwrap(),
            source.as_bytes()
        );

        for (action, expected_stderr) in [
            (
                "--write",
                "Found 1 file(s)\nReformatted: App.vue\n\nFormatted 1 file(s)\n  1 file(s) reformatted\n",
            ),
            (
                "--write",
                "Found 1 file(s)\n\nFormatted 1 file(s)\n  1 file(s) unchanged\n",
            ),
            (
                "--check",
                "Found 1 file(s)\n\nChecked 1 file(s)\n  1 file(s) already formatted\n",
            ),
        ] {
            let output = Command::new(env!("CARGO_BIN_EXE_vize"))
                .current_dir(project.path())
                .env("RAYON_NUM_THREADS", "1")
                .args(["fmt", "--no-config", action, "App.vue"])
                .output()
                .unwrap();
            assert_eq!(output.status.code(), Some(0), "{output:?}");
            assert_eq!(output.stdout, b"");
            assert_eq!(output.stderr, expected_stderr.as_bytes());
            assert_eq!(
                fs::read(project.path().join("App.vue")).unwrap(),
                formatted.as_bytes()
            );
        }

        build(project.path(), "after");
        let original_module = fs::read(project.path().join("before/App.js")).unwrap();
        assert!(!original_module.is_empty());
        assert_eq!(
            fs::read(project.path().join("after/App.js")).unwrap(),
            original_module,
            "formatting changed the complete compiled module for {source}"
        );
        assert_eq!(
            fs::read(project.path().join("App.vue")).unwrap(),
            formatted.as_bytes()
        );
    }
}

fn build(root: &Path, directory: &str) {
    let output = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(root)
        .env("RAYON_NUM_THREADS", "1")
        .args([
            "build",
            "--no-config",
            "--slow-threshold",
            "600000",
            "-o",
            directory,
            "-f",
            "js",
            "App.vue",
        ])
        .output()
        .unwrap();
    assert_eq!(output.status.code(), Some(0), "{output:?}");
    assert_eq!(output.stdout, b"");
    let stderr = std::str::from_utf8(&output.stderr).unwrap();
    let (head, timing) = stderr.rsplit_once(" compiled in ").unwrap();
    let (elapsed, tail) = timing.split_once('s').unwrap();
    let elapsed = elapsed.parse::<f64>().unwrap();
    assert!(elapsed.is_finite() && elapsed >= 0.0);
    assert_eq!(
        head,
        vize_shared_lib::cstr!("Built: App.vue -> {directory}/App.js\n\x1b[32m✓ 1 file")
    );
    assert_eq!(tail, "\x1b[0m\n");
}
