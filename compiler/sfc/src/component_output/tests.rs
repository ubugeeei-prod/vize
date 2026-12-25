#[test]
fn assembly_binds_an_inline_default_export_before_metadata() {
    let source = "export default { name: 'Plain' }\n";
    let shape = crate::module_shape::analyze_module_shape(source).expect("shape");
    let assembly = crate::component_output::assemble_sfc_component_output_with_shape(
        source,
        &shape,
        Some("abc123"),
    )
    .expect("assemble");

    assert!(crate::is_plain_javascript(&assembly.code));
    assert!(assembly.exports_component);
    assert_eq!(
        assembly.code,
        "const _sfc_main = { name: 'Plain' }\n\n_sfc_main.__scopeId = \"data-v-abc123\";\nexport default _sfc_main;"
    );
}

#[test]
fn assembly_appends_metadata_to_an_existing_sfc_main_default_export() {
    let source = "const _sfc_main = { name: 'Plain' };\nexport default _sfc_main;\n";
    let assembly = crate::component_output::assemble_sfc_component_output(source, Some("abc123"))
        .expect("assemble");

    assert!(crate::is_plain_javascript(&assembly.code));
    assert!(assembly.exports_component);
    assert_eq!(
        assembly.code,
        "const _sfc_main = { name: 'Plain' };\nexport default _sfc_main;\n\n_sfc_main.__scopeId = \"data-v-abc123\";"
    );
}

#[test]
fn assembly_leaves_a_conflicting_user_sfc_main_binding_untouched() {
    let source = "const _sfc_main = 'user';\nexport default { name: 'Plain' };\n";
    let assembly = crate::component_output::assemble_sfc_component_output(source, Some("abc123"))
        .expect("assemble");

    assert!(!assembly.exports_component);
    assert_eq!(assembly.code, source);
}

#[test]
fn assembly_preserves_a_named_default_function_binding() {
    let source =
        "export default function Widget() { return null; }\nWidget.displayName = 'Widget';\n";
    let assembly =
        crate::component_output::assemble_sfc_component_output(source, None).expect("assemble");

    assert!(crate::is_plain_javascript(&assembly.code));
    assert!(assembly.exports_component);
    assert_eq!(
        assembly.code,
        "function Widget() { return null; }\nWidget.displayName = 'Widget';\n\nexport { Widget as default };"
    );
}

#[test]
fn assembly_preserves_a_named_default_declaration_live_export() {
    let source =
        "export default function Widget() { return null; }\nWidget = () => 'replacement';\n";
    let assembly =
        crate::component_output::assemble_sfc_component_output(source, None).expect("assemble");

    assert!(crate::is_plain_javascript(&assembly.code));
    assert!(assembly.exports_component);
    assert_eq!(
        assembly.code,
        "function Widget() { return null; }\nWidget = () => 'replacement';\n\nexport { Widget as default };"
    );
}

#[test]
fn assembly_preserves_an_anonymous_default_declaration_boundary() {
    let source = "export default function(){return null;}\n(globalThis.count = 1);\n";
    let assembly =
        crate::component_output::assemble_sfc_component_output(source, None).expect("assemble");

    assert!(crate::is_plain_javascript(&assembly.code));
    assert!(assembly.exports_component);
    assert_eq!(
        assembly.code,
        "const _sfc_main = function(){return null;};\n(globalThis.count = 1);\n\nexport default _sfc_main;"
    );
}

#[test]
fn assembly_leaves_an_imported_sfc_main_binding_untouched() {
    let source = "import _sfc_main from './Base.js';\nexport default {};\n";
    let assembly =
        crate::component_output::assemble_sfc_component_output(source, None).expect("assemble");

    assert!(!assembly.exports_component);
    assert_eq!(assembly.code, source);
}

#[test]
fn assembly_leaves_a_destructured_sfc_main_binding_untouched() {
    let source = "const { _sfc_main } = base;\nexport default {};\n";
    let assembly =
        crate::component_output::assemble_sfc_component_output(source, None).expect("assemble");

    assert!(!assembly.exports_component);
    assert_eq!(assembly.code, source);
}

#[test]
fn assembly_uses_the_local_binding_for_an_aliased_render_export() {
    let source = "function view() { return null; }\nexport { view as render };\n";
    let assembly =
        crate::component_output::assemble_sfc_component_output(source, None).expect("assemble");

    assert!(crate::is_plain_javascript(&assembly.code));
    assert!(assembly.exports_component);
    assert_eq!(
        assembly.code,
        "function view() { return null; }\nexport { view as render };\n\nconst _sfc_main = { render: view };\nexport default _sfc_main;"
    );
}

#[test]
fn assembly_does_not_wrap_a_render_reexport_without_a_local_binding() {
    let source = "export { view as render } from './view.js';\n";
    let assembly =
        crate::component_output::assemble_sfc_component_output(source, None).expect("assemble");

    assert!(!assembly.exports_component);
    assert_eq!(assembly.code, source);
}
