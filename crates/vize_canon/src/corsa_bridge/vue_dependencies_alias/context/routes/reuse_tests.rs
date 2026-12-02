//! Physical edits must remain visible between different importer keys.

use super::RouteDiscovery;
use std::path::Path;
use vize_carton::{FxHashMap, FxHashSet};

#[test]
fn newly_created_transitive_vue_is_visible_inside_one_discovery() {
    let root = tempfile::tempdir().unwrap();
    let package = root.path().join("node_modules/component-types");
    write(
        &package.join("package.json"),
        r#"{"name":"component-types","types":"./index.d.ts"}"#,
    );
    write(
        &package.join("index.d.ts"),
        "export { default } from './Late.vue';\n",
    );
    let importers =
        ["first.ts", "second.ts", "third.ts"].map(|name| root.path().join("src").join(name));
    for importer in &importers {
        write(importer, "import 'component-types';\n");
    }
    let settings =
        crate::batch::virtual_project::package_resolution::PackageResolutionSettings::default();
    let mut resolver = crate::PackageRouteResolver::default();
    let (mut routes, mut reachability) = (FxHashMap::default(), FxHashMap::default());
    let (mut bindings, mut inputs) = (Vec::new(), FxHashSet::default());
    let mut discovery = RouteDiscovery::new(
        &settings,
        &mut resolver,
        &mut routes,
        &mut reachability,
        &mut bindings,
        &mut inputs,
        &[],
    );
    for importer in &importers[..2] {
        assert!(!discovery.resolve(
            importer,
            "component-types",
            crate::PackageResolutionMode::Import
        ));
    }
    write(&package.join("Late.vue"), "<template><div /></template>\n");
    assert!(discovery.resolve(
        &importers[2],
        "component-types",
        crate::PackageResolutionMode::Import
    ));
    drop(discovery);
    assert_eq!(resolver.metrics().reachability_checks, 3);
    assert!(inputs.contains(&package.join("Late.vue")));
    assert_eq!(bindings.len(), 1);
    assert_eq!(routes.len(), 1);
}

#[test]
fn changed_transitive_source_cannot_reuse_an_earlier_positive_scan() {
    let root = tempfile::tempdir().unwrap();
    let package = root.path().join("node_modules/component-types");
    write(
        &package.join("package.json"),
        r#"{"name":"component-types","types":"./index.d.ts"}"#,
    );
    let entry = package.join("index.d.ts");
    let original = "export { default } from './Live.vue';\n";
    let changed = "export { default } from './Gone.vue';\n";
    assert_eq!(original.len(), changed.len());
    write(&entry, original);
    let original_metadata = std::fs::metadata(&entry).unwrap();
    let modified = original_metadata.modified().unwrap();
    write(&package.join("Live.vue"), "<template><div /></template>\n");
    let importers =
        ["first.ts", "second.ts", "third.ts"].map(|name| root.path().join("src").join(name));
    for importer in &importers {
        write(importer, "import 'component-types';\n");
    }
    let settings =
        crate::batch::virtual_project::package_resolution::PackageResolutionSettings::default();
    let mut resolver = crate::PackageRouteResolver::default();
    let (mut routes, mut reachability) = (FxHashMap::default(), FxHashMap::default());
    let (mut bindings, mut inputs) = (Vec::new(), FxHashSet::default());
    let mut discovery = RouteDiscovery::new(
        &settings,
        &mut resolver,
        &mut routes,
        &mut reachability,
        &mut bindings,
        &mut inputs,
        &[],
    );
    for importer in &importers[..2] {
        assert!(discovery.resolve(
            importer,
            "component-types",
            crate::PackageResolutionMode::Import
        ));
    }
    write(&entry, changed);
    std::fs::File::options()
        .write(true)
        .open(&entry)
        .unwrap()
        .set_modified(modified)
        .unwrap();
    let changed_metadata = std::fs::metadata(&entry).unwrap();
    assert_eq!(changed_metadata.len(), original_metadata.len());
    assert_eq!(changed_metadata.modified().unwrap(), modified);
    assert!(!discovery.resolve(
        &importers[2],
        "component-types",
        crate::PackageResolutionMode::Import
    ));
    drop(discovery);
    assert_eq!(resolver.metrics().reachability_checks, 3);
    assert!(inputs.contains(&package.join("Gone.vue")));
    assert_eq!(bindings.len(), 2);
}

fn write(path: &Path, source: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, source).unwrap();
}
