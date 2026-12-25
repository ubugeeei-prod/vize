use super::*;
use core::fmt::Write;
use sha2::{Digest, Sha256};

fn sha256(bytes: &[u8]) -> String {
    let mut output = String::with_capacity(64);
    for byte in Sha256::digest(bytes).as_slice() {
        write!(output, "{byte:02x}").unwrap();
    }
    output
}

#[test]
fn original_five_project_names_paths_and_ambiguity_are_frozen() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../tests/_fixtures/davinci-routes");
    let expected: serde_json::Value =
        serde_json::from_str(include_str!("../original-project-routes.json")).unwrap();
    assert_eq!(
        expected["source"],
        "2ddc4f4da8b4d43423e25c3350bf4ecda02ae601"
    );
    let projects = expected["projects"].as_object().unwrap();
    assert_eq!(projects.len(), 5);
    for (name, original) in projects {
        let fixture = root.join(name);
        let bytes = std::fs::read(fixture.join("expected.txt")).unwrap();
        assert_eq!(
            sha256(&bytes),
            original["originalExpectedSHA256"].as_str().unwrap()
        );
        let mut paths = Vec::new();
        super::super::collect_scripts(&fixture, 0, &mut paths);
        let mut modules = ModuleSources::default();
        for path in paths {
            let source = std::fs::read_to_string(&path).unwrap();
            if source.contains("createRouter") || source.contains("path") {
                modules.add(
                    &path.strip_prefix(&fixture).unwrap().to_string_lossy(),
                    source,
                );
            }
        }
        let actual:Vec<_>=modules.routes().iter().map(|route| serde_json::json!({"name":route.name.as_str(),"path":route.path.as_deref()})).collect();
        assert_eq!(
            serde_json::to_value(actual).unwrap(),
            original["routes"],
            "{name}"
        );
    }
}

#[test]
fn original_platform_module_keys_extensions_and_index_order_are_retained() {
    let mut modules = ModuleSources::default();
    for path in [
        "./src/router/index.ts",
        "src/router/admin.ts",
        "src/router/admin.js",
        "src/routes/index.mts",
        "src/root.ts",
    ] {
        modules.add(path, "export {}".into());
    }
    modules.add("src/router/../router/admin.ts", "ignored duplicate".into());
    modules.add("src/ignored.vue", "<script>export {}</script>".into());
    assert_eq!(modules.entries.len(), 5);
    assert_eq!(modules.resolve(0, "./admin"), Some(1));
    assert_eq!(modules.resolve(0, "./admin.js"), Some(2));
    assert_eq!(modules.resolve(0, "../../src/routes"), Some(3));
    assert_eq!(modules.resolve(0, "../root"), Some(4));
    assert_eq!(modules.resolve(4, "./router"), Some(0));
    assert_eq!(modules.resolve(0, "@/router/admin"), None);
    assert_eq!(modules.resolve(0, "vue-router"), None);
    assert_eq!(modules.resolve(99, "./admin"), None);
    assert_eq!(modules.entries[0].path, "src/router/index.ts");
}

#[test]
fn malformed_imports_and_duplicate_route_names_never_get_spurious_path_details() {
    let mut modules = ModuleSources::default();
    modules.add("router.ts", "import {createRouter} from 'vue-router'; import extra from './broken'; createRouter({routes:[{name:'dup',path:'/a'},{name:'dup',path:'/b'},...extra]})".into());
    modules.add("broken.ts", "export default [".into());
    assert_eq!(
        modules.routes(),
        [ProjectRoute {
            name: String::new("dup"),
            path: None
        }]
    );
}

#[test]
fn actual_host_owners_are_lazy_once_per_demand_and_keep_their_original_buffers() {
    let mut sources = ModuleSources::default();
    for (path, source) in [
        (
            "router.ts",
            "import {createRouter} from 'vue-router'; import routes from './routes'; createRouter({routes}); createRouter({routes})",
        ),
        ("routes.ts", "export default [{name:'r',path:'/'}]"),
        ("unrelated.ts", "const path='/unrelated';"),
        ("broken.ts", "const path = ["),
    ] {
        sources.add(path, source.into());
    }
    let arena = Allocator::default();
    let programs = NativePrograms::new(&sources, &arena);
    assert!(programs.syntax.iter().all(|slot| slot.get().is_none()));
    let facts = RouteFacts::observe(&programs, |from, spec| sources.resolve(from, spec)).unwrap();
    assert_eq!(facts.named_routes()[0].declarations, 2);
    assert_eq!(
        programs
            .syntax
            .iter()
            .map(|slot| slot.get().is_some())
            .collect::<Vec<_>>(),
        [true, true, false, false]
    );
    for index in [0, 1] {
        let owner = programs.syntax[index]
            .get()
            .unwrap()
            .as_ref()
            .unwrap()
            .as_ref();
        assert!(core::ptr::eq(
            owner.block().source(),
            sources.entries[index].source.as_str()
        ));
        let original = &raw const *owner;
        assert!(programs.syntax(index).is_some());
        assert!(programs.syntax(index).is_some());
        let observed = programs.syntax[index]
            .get()
            .unwrap()
            .as_ref()
            .unwrap()
            .as_ref();
        assert_eq!(original, &raw const *observed);
    }
}
