use vize_carton::FxHashMap;

use crate::corsa_bridge::vue_dependencies_alias::AliasContext;
use crate::corsa_bridge::vue_dependencies_alias::context::routes::RouteDiscovery;

#[test]
fn exhausted_editor_route_keeps_native_spelling_and_invalidation_inputs() {
    let root = tempfile::tempdir().unwrap();
    let host = root.path().join("src/App.vue");
    let package = root.path().join("node_modules/chart-like");
    let manifest = package.join("package.json");
    let oversized = package.join("dist/index.js");
    write(&root.path().join("tsconfig.json"), "{}\n");
    write(
        &host,
        "<script setup lang=\"ts\">import { Chart } from 'chart-like'; void Chart</script>\n",
    );
    write(
        &manifest,
        r#"{"name":"chart-like","exports":{".":{"types":"./dist/index.d.ts","import":"./dist/index.js"}}}"#,
    );
    write(
        &package.join("dist/index.d.ts"),
        "export declare class Chart {}\n",
    );
    write(&oversized, &"x".repeat(129 * 1024));

    let source = std::fs::read_to_string(&host).unwrap();
    let context = AliasContext::for_host(&host, &source, &FxHashMap::default());

    assert!(context.aliases.is_empty());
    assert!(context.package_routes.is_empty());
    assert_eq!(
        context
            .mirror
            .as_ref()
            .unwrap()
            .registered_original_paths_sorted(),
        vec![vize_carton::path::canonicalize_non_verbatim(&host)]
    );
    assert!(
        context
            .route_inputs
            .iter()
            .any(|path| { path.ends_with("node_modules/chart-like/package.json") })
    );
    assert!(
        context
            .route_inputs
            .iter()
            .any(|path| path.ends_with("node_modules/chart-like/dist/index.js"))
    );

    // The assertions above also hold for a completed scan, so pin the outcome
    // itself: removing the byte guard turns this into a finished scan and drops
    // the exhaustion counter back to zero.
    let settings =
        crate::batch::virtual_project::package_resolution::PackageResolutionSettings::default();
    let mut resolver = crate::PackageRouteResolver::default();
    let mut routes = FxHashMap::default();
    let mut reachability = FxHashMap::default();
    let mut bindings = Vec::new();
    let mut inputs = vize_carton::FxHashSet::default();
    let mut discovery = RouteDiscovery::new(
        &settings,
        &mut resolver,
        &mut routes,
        &mut reachability,
        &mut bindings,
        &mut inputs,
        &[],
    );
    assert!(!discovery.resolve(&host, "chart-like", crate::PackageResolutionMode::Import));

    let metrics = resolver.metrics();
    assert_eq!(metrics.reachability_checks, 1);
    assert_eq!(metrics.reachability_budget_exceeded, 1);
}

#[test]
fn reachability_cache_shares_equal_routes_and_separates_packages_and_contexts() {
    let root = tempfile::tempdir().unwrap();
    let importer = root.path().join("src/entry.ts");
    let sibling_importer = root.path().join("src/nested/entry.ts");
    let other_importer = root.path().join("other/entry.ts");
    for path in [&importer, &sibling_importer, &other_importer] {
        write(path, "import type { Value } from 'typed-package';\n");
    }
    // `other` resolves the same specifier to its own copy of the package.
    for package in [
        root.path().join("node_modules/typed-package"),
        root.path().join("other/node_modules/typed-package"),
    ] {
        write(
            &package.join("package.json"),
            r#"{"name":"typed-package","types":"./index.d.ts"}"#,
        );
        write(&package.join("index.d.ts"), "export interface Value {}\n");
    }
    let settings =
        crate::batch::virtual_project::package_resolution::PackageResolutionSettings::default();
    let mut resolver = crate::PackageRouteResolver::default();
    let mut routes = FxHashMap::default();
    let mut reachability = FxHashMap::default();
    let mut bindings = Vec::new();
    let mut inputs = vize_carton::FxHashSet::default();
    let mut discovery = RouteDiscovery::new(
        &settings,
        &mut resolver,
        &mut routes,
        &mut reachability,
        &mut bindings,
        &mut inputs,
        &[],
    );

    assert!(!discovery.resolve(
        &importer,
        "typed-package",
        crate::PackageResolutionMode::Import,
    ));
    assert!(!discovery.resolve(
        &importer,
        "typed-package",
        crate::PackageResolutionMode::Require,
    ));
    // Another importer reaching the equal route shares its scan; a separate
    // copy of the package is scanned on its own.
    for importer in [&sibling_importer, &other_importer] {
        assert!(!discovery.resolve(
            importer,
            "typed-package",
            crate::PackageResolutionMode::Import,
        ));
    }
    // A repeated resolution is a cache hit, so it must not scan again or move
    // the cumulative work counters.
    assert!(!discovery.resolve(
        &importer,
        "typed-package",
        crate::PackageResolutionMode::Import,
    ));

    assert_eq!(reachability.len(), 3);
    assert!(reachability.values().all(|routes| routes.len() == 1));
    assert_eq!(resolver.metrics().reachability_checks, 3);

    // The next preparation starts a fresh map but reuses the session scan,
    // whichever importer reaches the route first.
    let (mut routes, mut reachability) = (FxHashMap::default(), FxHashMap::default());
    let mut discovery = RouteDiscovery::new(
        &settings,
        &mut resolver,
        &mut routes,
        &mut reachability,
        &mut bindings,
        &mut inputs,
        &[],
    );
    assert!(!discovery.resolve(
        &sibling_importer,
        "typed-package",
        crate::PackageResolutionMode::Import,
    ));
    assert_eq!(resolver.metrics().reachability_checks, 3);
}

fn write(path: &std::path::Path, content: &str) {
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, content).unwrap();
}
