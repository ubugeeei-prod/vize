//! #14779: separate physical Vue installs select inline helpers; a callback
//! ref must not instantiate an unused recursive global property.

use std::path::{Path, PathBuf};

use super::{
    TSGO_ENV, check_project, install_mapper_manifest, install_vue_package, output_text,
    shared_helper_scope::install_helper_sdk, support::copy_fixture,
};

macro_rules! reported {
    ($file:literal) => {
        include_str!(concat!(env!("CARGO_MANIFEST_DIR"),
            "/../../tests/_fixtures/differential/typechecker/callback-ref-recursive-custom-properties-14779/",
            $file, ".txt"))
    };
}

fn write(root: &Path, name: &str, source: &str) {
    let file = root.join(name);
    std::fs::create_dir_all(file.parent().unwrap()).unwrap();
    std::fs::write(file, source).unwrap();
}

fn clean(host: &Path, project: &Path) {
    let output = check_project(host, project, "tsconfig.json");
    assert_eq!(output.status.code(), Some(0), "{}", output_text(&output));
    assert_eq!(output.stdout, b"", "{}", output_text(&output));
    assert_eq!(output.stderr, b"", "{}", output_text(&output));
}

#[cfg(unix)]
#[test]
fn recursive_globals_remain_lazy_for_separate_and_shared_vue_installs() {
    let Some(host) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping exact callback-ref host: {TSGO_ENV} is not set");
        return;
    };
    let temporary = tempfile::tempdir().unwrap();
    let root = temporary.path();
    let sdk = root.join("sdk");
    install_mapper_manifest(&sdk);
    install_helper_sdk(&sdk);
    install_vue_package(&sdk);
    let vue = sdk.join("node_modules/vue").canonicalize().unwrap();
    let app = root.join("app");
    std::fs::create_dir_all(app.join("node_modules")).unwrap();
    std::os::unix::fs::symlink(sdk.join("node_modules/vize"), app.join("node_modules/vize"))
        .unwrap();
    // The copied Vue has the same version and declarations, with a distinct
    // physical package identity. Its imports still reach the real Vue deps.
    copy_fixture(&vue, &app.join("node_modules/vue"));
    std::os::unix::fs::symlink(
        vue.parent().unwrap().join("@vue"),
        app.join("node_modules/@vue"),
    )
    .unwrap();
    assert_ne!(app.join("node_modules/vue").canonicalize().unwrap(), vue);
    for (name, source) in [
        ("tsconfig.json", reported!("tsconfig.json")),
        ("src/Child.vue", reported!("src/Child.vue")),
        ("src/Parent.vue", reported!("src/Parent.vue")),
        ("src/globals.d.ts", reported!("src/globals.d.ts")),
        ("src/theme.ts", reported!("src/theme.ts")),
    ] {
        write(&app, name, source);
    }
    let original = reported!("src/Parent.vue");
    for shared in [false, true] {
        if shared {
            std::fs::rename(app.join("node_modules/vue"), root.join("app-vue-copy")).unwrap();
            std::os::unix::fs::symlink(&vue, app.join("node_modules/vue")).unwrap();
        }
        let original_globals = reported!("src/globals.d.ts");
        for globals in [
            original_globals.to_owned(),
            original_globals.replace(
                "interface ComponentCustomProperties {",
                "interface ComponentCustomProperties {\n    readonly [key: `$${string}`]: unknown",
            ),
        ] {
            write(&app, "src/globals.d.ts", &globals);
            write(&app, "src/Parent.vue", original);
            clean(&host, &app);
            // An authored VNodeRef-compatible annotation remains accepted too.
            write(
                &app,
                "src/Parent.vue",
                &original.replace(
                    "(value) => bind(value)",
                    "(value: Element | import('vue').ComponentPublicInstance | null) => bind(value)",
                ),
            );
            clean(&host, &app);
            write(
                &app,
                "src/Parent.vue",
                &original.replace(
                    "(value) => bind(value)",
                    "(value) => value?.$emit('submit', 1)",
                ),
            );
            let output = check_project(&host, &app, "tsconfig.json");
            assert_eq!(output.status.code(), Some(2), "{}", output_text(&output));
            assert_eq!(output.stderr, b"", "{}", output_text(&output));
            assert_eq!(
                std::str::from_utf8(&output.stdout).unwrap(),
                "src/Parent.vue(8,40): error TS2769: No overload matches this call.\n  The last overload gave the following error.\n    Argument of type '\"submit\"' is not assignable to parameter of type 'never'.\n"
            );
        }
    }
}
