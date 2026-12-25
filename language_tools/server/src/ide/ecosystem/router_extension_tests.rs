use vize_shared_lib::cstr;

use super::{router::route_params_for_file, router_test_support::file_uri};

#[test]
fn infers_params_from_module_route_file_names() {
    let uri = file_uri("file:///repo/src/pages/[tenant]/settings.server.mts");
    let params = route_params_for_file(&uri);

    assert_eq!(
        cstr!("{params:?}"),
        r#"[RouteParam { name: "tenant", optional: false, repeatable: false }]"#
    );

    let uri = file_uri("file:///repo/src/pages/docs/[...slug].cjs");
    let params = route_params_for_file(&uri);

    assert_eq!(
        cstr!("{params:?}"),
        r#"[RouteParam { name: "slug", optional: false, repeatable: true }]"#
    );
}
