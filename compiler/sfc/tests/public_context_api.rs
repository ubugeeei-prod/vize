//! External-crate compatibility for the context's original public field shape.
use vize_compiler_sfc::{
    BindingMetadata, BindingType,
    script::{ScriptCompileContext, ScriptSetupMacros},
};

fn original_literal(source: &str) -> ScriptCompileContext {
    ScriptCompileContext {
        source: source.into(),
        bindings: BindingMetadata::default(),
        macros: ScriptSetupMacros::default(),
        has_define_props_call: false,
        has_define_emits_call: false,
        has_define_expose_call: false,
        has_define_options_call: false,
        has_define_slots_call: false,
        has_define_model_call: false,
        emits_runtime_decl: None,
        emits_type_decl: None,
        emit_decl_id: None,
        interfaces: Default::default(),
        type_aliases: Default::default(),
    }
}

#[test]
fn original_context_literal_update_pattern_and_methods_remain_usable_externally() {
    let _: fn(&str) -> ScriptCompileContext = ScriptCompileContext::new;
    let _: fn(&mut ScriptCompileContext) = ScriptCompileContext::analyze;
    let _: fn(&mut ScriptCompileContext) = ScriptCompileContext::extract_all_macros;
    let _: fn(&mut ScriptCompileContext, &str) = ScriptCompileContext::collect_types_from;
    let _: fn(&mut ScriptCompileContext, &oxc_ast::ast::Program<'_>, &str) =
        ScriptCompileContext::analyze_program;

    let source = "const { count } = defineProps(['count']);";
    let mut context = ScriptCompileContext {
        source: source.into(),
        ..original_literal("")
    };
    context.analyze();
    let ScriptCompileContext {
        source: retained,
        bindings,
        macros,
        has_define_props_call,
        has_define_emits_call: _,
        has_define_expose_call: _,
        has_define_options_call: _,
        has_define_slots_call: _,
        has_define_model_call: _,
        emits_runtime_decl: _,
        emits_type_decl: _,
        emit_decl_id: _,
        interfaces: _,
        type_aliases: _,
    } = context;
    assert_eq!(retained, source);
    assert!(has_define_props_call);
    assert!(macros.props_destructure.is_some());
    assert_eq!(bindings.bindings.get("count"), Some(&BindingType::Props));
    assert!(bindings.is_script_setup);
}
