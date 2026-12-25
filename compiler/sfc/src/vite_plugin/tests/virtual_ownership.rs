use super::super::{classify_vite_plugin_request, normalize_virtual_vue_module_id};

#[test]
fn foreign_typescript_modules_keep_their_authored_suffix() {
    for id in [
        "virtual:demo.vue.ts",
        "virtual:demo.vue.tsx",
        "virtual:demo.vue.ts?import",
        "virtual:demo.vue.tsx?nuxt_component",
        "virtual:demo.vue.ts?vue",
        "virtual:demo.vue.ts?vize",
        "/src/App.vue.ts",
        "C:/src/App.vue.tsx",
    ] {
        let request = classify_vite_plugin_request(id);
        assert_eq!(request.normalized_vue_path, request.path, "{id}");
        assert!(!request.is_vue_sfc_path, "{id}");
        assert_eq!(normalize_virtual_vue_module_id(id).as_str(), id);
    }
}

#[test]
fn owned_virtual_protocols_keep_their_vue_identity() {
    for (id, expected) in [
        ("\0/src/App.vue.ts", "\0/src/App.vue"),
        ("\0/src/App.vue.tsx?macro=true", "\0/src/App.vue"),
        ("\0vize-ssr:/src/App.vue.ts", "\0vize-ssr:/src/App.vue"),
        ("/src/App.vue.ts?vue&vize", "/src/App.vue"),
        ("/src/App.vue.tsx?vue&vize-ssr", "/src/App.vue"),
        ("/src/App.vue", "/src/App.vue"),
    ] {
        let request = classify_vite_plugin_request(id);
        assert_eq!(request.normalized_vue_path.as_str(), expected, "{id}");
        assert!(request.is_vue_sfc_path, "{id}");
    }
}
