//! #14169: consume only emitted declarations through ordinary TypeScript
//! resolution, with no `.vue` sources, mapper, or ambient wildcard shim.

use super::*;

#[test]
fn emitted_sfc_declarations_resolve_in_bundler_node16_and_nodenext() {
    let Some(corsa) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let library = create_cli_project(
        "arbitrary-extension-declaration-library",
        &[
            ("package.json", r#"{"type":"module"}"#),
            (
                "src/Greeting.vue",
                "<script lang=\"ts\">\nexport interface PublicProps { name: string }\n</script>\n<script setup lang=\"ts\">\ndefineProps<PublicProps>()\n</script>\n<template><p>{{ name }}</p></template>\n",
            ),
            (
                "src/index.ts",
                "export { default as Greeting } from './Greeting.vue';\nexport type { PublicProps } from './Greeting.vue';\n",
            ),
        ],
    );
    vue_stub::install_vue_jsx_type_stub(&library);
    let emit = Command::new(env!("CARGO_BIN_EXE_vize"))
        .current_dir(&library)
        .env("CORSA_PATH", corsa.as_str())
        .args([
            "check",
            "src",
            "--declaration",
            "--declaration-dir",
            "types",
        ])
        .output()
        .unwrap();
    assert!(emit.status.success(), "{emit:?}");
    assert!(library.join("types/Greeting.d.vue.ts").is_file());
    assert!(library.join("types/Greeting.vue.d.ts").is_file());

    let consumer = create_cli_project(
        "arbitrary-extension-declaration-consumer",
        &[
            ("package.json", r#"{"type":"module"}"#),
            ("src/index.ts", ""),
        ],
    );
    vue_stub::install_vue_jsx_type_stub(&consumer);
    let package = consumer.join("node_modules/greeting-lib");
    super::packed_consumer::copy_tree(&library.join("types"), &package);
    std::fs::write(
        package.join("package.json"),
        r#"{"name":"greeting-lib","type":"module","exports":{".":{"types":"./index.d.ts","default":"./index.js"}}}"#,
    )
    .unwrap();
    for (resolution, module) in [
        ("bundler", "ESNext"),
        ("node16", "Node16"),
        ("nodenext", "NodeNext"),
    ] {
        for skip in [false, true] {
            std::fs::write(
                consumer.join("tsconfig.json"),
                cstr!(r#"{{"compilerOptions":{{"strict":true,"target":"ES2022","module":"{module}","moduleResolution":"{resolution}","noEmit":true,"skipLibCheck":{skip}}},"include":["src"]}}"#).as_str(),
            ).unwrap();
            for (value, succeeds) in [("'ok'", true), ("123", false)] {
                std::fs::write(
                    consumer.join("src/index.ts"),
                    cstr!("import {{ Greeting }} from 'greeting-lib';\nimport type {{ PublicProps }} from 'greeting-lib';\nconst props: InstanceType<typeof Greeting>['$props'] = {{ name: {value} }};\nconst exported: PublicProps = props;\nvoid exported;\n").as_str(),
                ).unwrap();
                let checked = Command::new(corsa.as_str())
                    .current_dir(&consumer)
                    .args(["--project", "tsconfig.json", "--pretty", "false"])
                    .output()
                    .unwrap();
                let stdout = std::str::from_utf8(&checked.stdout).unwrap();
                let stderr = std::str::from_utf8(&checked.stderr).unwrap();
                assert_eq!(
                    checked.status.success(),
                    succeeds,
                    "{resolution} skipLibCheck={skip}: {stdout}\n{stderr}"
                );
                if !succeeds {
                    assert!(stdout.contains("TS2322"), "{stdout}\n{stderr}");
                    assert!(!stdout.contains("TS2307"), "{stdout}\n{stderr}");
                }
            }
        }
    }
    let _ = std::fs::remove_dir_all(library);
    let _ = std::fs::remove_dir_all(consumer);
}
