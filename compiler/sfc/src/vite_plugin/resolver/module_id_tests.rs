use super::{normalize_resolved_vue_path, resolve_vue_path};

#[cfg(windows)]
#[test]
fn windows_sfc_ids_use_forward_slashes() {
    for (id, importer, resolved) in [
        (r"C:\app\src\App.vue", None, "C:/app/src/App.vue"),
        ("C:/app/src/../App.vue", None, "C:/app/App.vue"),
        ("src/App.vue", None, "C:/app/src/App.vue"),
        (
            "../Panel.vue",
            Some(r"C:\app\src\pages\Home.vue"),
            "C:/app/src/Panel.vue",
        ),
        (
            "./Panel.vue",
            Some("\0C:/app/src/Home.vue.ts"),
            "C:/app/src/Panel.vue",
        ),
        (
            r"\\host\share\src\App.vue",
            None,
            "//host/share/src/App.vue",
        ),
    ] {
        for root in [r"C:\app", "C:/app"] {
            assert_eq!(
                resolve_vue_path(root, id, importer).as_str(),
                resolved,
                "{id}"
            );
        }
    }
    assert_eq!(
        normalize_resolved_vue_path(r"C:\app\pkg\Panel.vue?import").as_deref(),
        Some("C:/app/pkg/Panel.vue")
    );
}

#[cfg(not(windows))]
#[test]
fn backslashes_stay_filename_characters_outside_windows() {
    let importer = Some("/project/src/Home.vue");
    assert_eq!(
        resolve_vue_path("/project", r"./a\b.vue", importer).as_str(),
        r"/project/src/a\b.vue"
    );
    assert_eq!(
        resolve_vue_path("/project", r"src/\\?\C:\x.vue", None).as_str(),
        r"/project/src/\\?\C:\x.vue"
    );
    assert_eq!(
        normalize_resolved_vue_path(r"/project/a\b.vue").as_deref(),
        Some(r"/project/a\b.vue")
    );
}
