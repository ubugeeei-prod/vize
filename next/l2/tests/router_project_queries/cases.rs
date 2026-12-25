use vize_ir_l2::framework::vue_router::{NamedRoute, OpenReason, RouteFacts, RouterTree};
use vize_shared_lib::{Allocator, Span, String};

mod custody;
mod programs;
use programs::TestPrograms;

fn facts(
    sources: &[(&str, &str)],
    edges: &[(usize, &str, usize)],
) -> (Vec<RouterTree>, Vec<NamedRoute>) {
    let arena = Allocator::default();
    let programs = TestPrograms::new(sources, &arena);
    let facts = RouteFacts::observe(&programs, |from, specifier| {
        edges
            .iter()
            .find(|edge| edge.0 == from && edge.1 == specifier)
            .map(|edge| edge.2)
    })
    .unwrap();
    for (module, (path, source)) in facts.modules().iter().zip(sources) {
        assert_eq!(module.path(), *path);
        assert!(core::ptr::eq(module.source().source(), *source));
    }
    (facts.trees().to_vec(), facts.named_routes().to_vec())
}

#[test]
fn original_scopes_import_aliases_and_namespace_calls_remain_distinct() {
    let source = r#"import {createRouter as make} from 'vue-router';
import * as VR from 'vue-router';
const routes = [{name:'outer',path:'/outer'}];
make({routes});
function shadow(make, routes) { make({routes}); }
function local(routes) { VR.createRouter({routes}); }
VR.createRouter({routes:[{name:'namespace',path:'/ns'}]});"#;
    let (trees, named) = facts(&[("router.ts", source)], &[]);
    assert_eq!(trees.len(), 3);
    assert_eq!(
        named.iter().map(|r| r.name.as_str()).collect::<Vec<_>>(),
        ["namespace", "outer"]
    );
    assert!(trees[0].open.is_empty());
    assert!(matches!(
        trees[1].open.as_slice(),
        [OpenReason::DynamicRoutes { module: 0, .. }]
    ));
    assert!(trees[2].open.is_empty());
}

#[test]
fn malformed_modules_open_each_tree_without_discarding_other_names() {
    let valid =
        "import {createRouter} from 'vue-router'; createRouter({routes:[{name:'kept',path:'/'}]})";
    let (trees, named) = facts(
        &[
            ("router.ts", valid),
            ("broken.ts", "createRouter({"),
            ("plugin.ts", "x.addRoute({"),
        ],
        &[],
    );
    assert_eq!(named[0].name, "kept");
    assert_eq!(
        trees[0].open,
        [
            OpenReason::DynamicRoutes {
                module: 1,
                span: Span::new(0, 14)
            },
            OpenReason::AddRoute {
                module: 2,
                span: Span::new(0, 12)
            },
        ]
    );
}

#[test]
fn module_comments_and_foreign_wrappers_preserve_global_open_accounting() {
    let valid =
        "import {createRouter} from 'vue-router'; createRouter({routes:[{name:'kept',path:'/'}]})";
    for suspicious in [
        "// createRouter",
        "export {createRouter} from 'vue-router'",
        "import {createRouter} from './wrapper'; createRouter({routes:[]})",
    ] {
        let (trees, _) = facts(&[("router.ts", valid), ("extra.ts", suspicious)], &[]);
        assert_eq!(
            trees[0].open,
            [OpenReason::DynamicRoutes {
                module: 1,
                span: Span::new(0, suspicious.len() as u32)
            }]
        );
    }
}

#[test]
fn relative_default_named_and_reexported_route_arrays_keep_their_owners() {
    let sources = [
        (
            "router.ts",
            "import {createRouter} from 'vue-router'; import routes from './routes'; createRouter({routes})",
        ),
        ("routes.ts", "export {children as default} from './nested'"),
        (
            "nested.ts",
            "const hidden=[{name:'nested',path:'/n/:id?'}]; export {hidden as children}",
        ),
    ];
    let (trees, named) = facts(&sources, &[(0, "./routes", 1), (1, "./nested", 2)]);
    assert!(trees[0].open.is_empty());
    assert_eq!(named[0].module, 2);
    assert_eq!(named[0].name, "nested");
    assert_eq!(named[0].path.as_deref(), Some("/n/:id?"));
    assert!(named[0].params.as_ref().unwrap()[0].optional);
    assert_eq!(
        sources[2]
            .1
            .get(named[0].name_span.start as usize..named[0].name_span.end as usize)
            .unwrap(),
        "'nested'"
    );
}

#[test]
fn duplicate_names_keep_first_facts_and_count_every_declaration() {
    let source = "import {createRouter} from 'vue-router'; createRouter({routes:[{name:'dup',path:'/a/:first'}]}); createRouter({routes:[{name:'dup',path:'/b'}]})";
    let (_, named) = facts(&[("router.ts", source)], &[]);
    assert_eq!(named.len(), 1);
    assert_eq!(named[0].declarations, 2);
    assert_eq!(named[0].router, 0);
    assert_eq!(named[0].path.as_deref(), Some("/a/:first"));
    assert_eq!(named[0].params.as_ref().unwrap()[0].name, "first");
}

#[test]
fn unknown_spreads_can_be_overridden_and_absolute_children_reset_unknown_paths() {
    let source = r#"import {createRouter} from 'vue-router'; createRouter({routes:[
{...unknown,name:'restored',path:'/r'},
{name:'lost',path:'/l',...unknown},
{path:dynamic,children:[{name:'absolute',path:'/a'},{name:'relative',path:'r'}]},
{name:undefined,path:'/unnamed'}]})"#;
    let (trees, named) = facts(&[("router.ts", source)], &[]);
    assert_eq!(
        named
            .iter()
            .map(|r| (r.name.as_str(), r.path.as_deref()))
            .collect::<Vec<_>>(),
        [
            ("absolute", Some("/a")),
            ("relative", None),
            ("restored", Some("/r"))
        ]
    );
    assert_eq!(trees[0].open.len(), 3);
    assert_eq!(trees[0].records[3].parent, Some(2));
    assert_eq!(trees[0].records[4].parent, Some(2));
}

#[test]
fn unresolved_or_out_of_project_imports_and_cycles_stay_open() {
    let source = "import {createRouter} from 'vue-router'; import routes from './routes'; createRouter({routes})";
    for edges in [&[][..], &[(0, "./routes", 99)][..]] {
        let (trees, named) = facts(&[("router.ts", source)], edges);
        assert!(named.is_empty());
        assert!(matches!(
            trees[0].open.as_slice(),
            [OpenReason::DynamicRoutes { module: 0, .. }]
        ));
    }
    let cycle = "export {default} from './routes'";
    let (trees, named) = facts(
        &[("router.ts", source), ("routes.ts", cycle)],
        &[(0, "./routes", 1), (1, "./routes", 1)],
    );
    assert!(named.is_empty());
    assert_eq!(trees[0].open.len(), 1);
}

#[test]
fn original_thirty_two_value_depth_boundary_is_preserved() {
    use core::fmt::Write;
    for count in [30, 31] {
        let mut source =
            String::new("import {createRouter} from 'vue-router'; createRouter({routes:r0});");
        for index in 0..count {
            if index + 1 == count {
                writeln!(source, "const r{index}=[{{name:'deep',path:'/'}}];").unwrap();
            } else {
                writeln!(source, "const r{index}=r{};", index + 1).unwrap();
            }
        }
        let (trees, named) = facts(&[("router.ts", &source)], &[]);
        assert_eq!(named.len(), usize::from(count == 30));
        assert_eq!(trees[0].open.len(), usize::from(count == 31));
    }
}
