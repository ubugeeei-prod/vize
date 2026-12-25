//! Emit helpers by lexical ownership; never rewrite a generated block afterward.

use super::super::template_ref_keys::TemplateRefUsage;
use crate::virtual_ts::generated_names::push_lib_text;
use crate::virtual_ts::helpers::setup_macros::{
    SETUP_MACRO_HELPERS, VUE_SETUP_HELPERS, VUE_SETUP_HELPERS_HOISTED, WITH_DEFAULTS_DOCS_EMBEDDED,
};
use oxc_parser::ParserReturn;
use oxc_semantic::SemanticBuilder;
use oxc_span::SourceType;
use vize_carton::{CompactString, FxHashSet, String, append};
use vize_semantic::Croquis;
use vize_semantic::script_parser::{
    ScriptParses, with_shared_parse, with_shared_program_for_analysis,
};

pub(crate) struct SetupHelperPlan {
    shadowed: FxHashSet<CompactString>,
    pub(crate) macro_results: Vec<CompactString>,
    pub(super) emit_calls: Vec<super::emit_navigation::OwnedEmitCall>,
    pub(in crate::virtual_ts::generator) template_refs: TemplateRefUsage,
    /// Native JSX refs of a script whose calls the registry types.
    pub(super) script_jsx_refs: Vec<super::script_jsx_refs::ScriptJsxRef>,
    active_template_ref: bool,
    /// Editor projections keep authored prop JSDoc on `withDefaults` results.
    pub(super) with_defaults_docs: bool,
    /// Hoisted editor modules keep their own `__DefineProps` owner alias.
    module_local_props: bool,
    runtime_null_props: Option<super::runtime_null_props::NullPropKeys>,
}

impl SetupHelperPlan {
    #[cfg(test)]
    pub(crate) fn collect(
        summary: &Croquis,
        source: Option<&str>,
        preserve_event_navigation: bool,
        configured_global_template_ref: crate::virtual_ts::TemplateRefOwnership,
    ) -> Self {
        Self::collect_with_parses(
            None,
            summary,
            source,
            preserve_event_navigation,
            configured_global_template_ref,
        )
    }

    /// [`Self::collect`] reading `source` through the projection's shared parses.
    pub(crate) fn collect_with_parses(
        parses: Option<&ScriptParses<'_>>,
        summary: &Croquis,
        source: Option<&str>,
        preserve_event_navigation: bool,
        configured_global_template_ref: crate::virtual_ts::TemplateRefOwnership,
    ) -> Self {
        shadowed_helpers(
            parses,
            summary,
            source,
            preserve_event_navigation,
            configured_global_template_ref,
        )
    }

    /// The plan for one generated component. Editor projections (navigation
    /// or a named content-mapper component) also keep authored prop JSDoc on
    /// `withDefaults` results; batch and native projections keep their bytes.
    pub(in crate::virtual_ts::generator) fn for_generation(
        parses: Option<&ScriptParses<'_>>,
        summary: &Croquis,
        source: Option<&str>,
        options: crate::virtual_ts::VirtualTsGenerationOptions<'_>,
    ) -> Self {
        let mut plan = Self::collect_with_parses(
            parses,
            summary,
            source,
            options.preserve_event_navigation,
            options.configured_global_template_ref,
        );
        plan.with_defaults_docs = (options.preserve_event_navigation
            || options.component_name.is_some())
            && summary.macros.with_defaults_expression().is_some();
        plan.module_local_props = options.local_component_ownership_helpers;
        plan
    }

    #[cfg(feature = "native")]
    pub(in crate::virtual_ts::generator) fn emit_error_recovery(
        &self,
        ts: &mut crate::virtual_ts::TextBuf,
        hoisted: bool,
    ) {
        emit(ts, self, hoisted, false, false, false);
    }

    pub(crate) fn emit_import_anchors(&self, ts: &mut crate::virtual_ts::TextBuf) {
        self.template_refs.emit_import_anchors(ts);
    }

    pub(crate) fn template_emit_initializer(
        &self,
        ts: &mut crate::virtual_ts::TextBuf,
        summary: &Croquis,
        generic_parameters: Option<&crate::virtual_ts::generic_parameters::GenericParameters>,
    ) -> Option<String> {
        let emits = summary
            .macros
            .define_emits()
            .filter(|_| !self.shadowed.contains("defineEmits"));
        let base = emits.and_then(|emits| {
            if let Some(type_args) = emits.type_args.as_deref() {
                let inner = super::super::emits::inner_type_of(type_args);
                Some(vize_carton::cstr!("__EmitFn<{inner}>"))
            } else if let Some(args) = emits.runtime_args.as_ref() {
                append!(
                    *ts,
                    "    const __vize_template_emit = defineEmits({args});\n"
                );
                Some(String::from("typeof __vize_template_emit"))
            } else {
                None
            }
        });
        let models = (!self.shadowed.contains("defineModel"))
            .then(|| super::super::emits::template_model_emit_type(summary, generic_parameters))
            .flatten();
        let ty = match (base, models) {
            (Some(base), Some(models)) => vize_carton::cstr!("{base} & {models}"),
            (Some(ty), None) | (None, Some(ty)) => ty,
            (None, None) => return None,
        };
        Some(vize_carton::cstr!("(void 0) as unknown as {ty}"))
    }
}

pub(super) fn emit(
    ts: &mut crate::virtual_ts::TextBuf,
    plan: &SetupHelperPlan,
    hoisted: bool,
    generic_props: bool,
    typed_refs: bool,
    preserve_with_defaults_docs: bool,
) {
    let shadowed = &plan.shadowed;
    if shadowed.is_empty()
        && !generic_props
        && !typed_refs
        && !plan.active_template_ref
        && !preserve_with_defaults_docs
        && plan.runtime_null_props.is_none()
    {
        push_lib_text(
            ts,
            if hoisted {
                VUE_SETUP_HELPERS_HOISTED
            } else {
                VUE_SETUP_HELPERS
            },
        );
        return;
    }
    ts.push_str(if hoisted {
        "  // Compiler macros (setup-scope only; signatures hoisted to the shared helpers file)\n"
    } else {
        "  // Compiler macros (only valid in setup scope, not global)\n"
    });
    if typed_refs {
        plan.template_refs.emit_inference_helpers(ts);
    }
    for helper in SETUP_MACRO_HELPERS {
        if shadowed.contains(helper.name) {
            continue;
        }
        if helper.name == "defineProps"
            && let Some(keys) = &plan.runtime_null_props
        {
            super::runtime_null_props::emit(ts, keys, hoisted, generic_props);
        } else if helper.name == "defineProps" && generic_props {
            push_lib_text(
                ts,
                if hoisted {
                    GENERIC_PROPS_HOISTED
                } else {
                    GENERIC_PROPS_EMBEDDED
                },
            );
        } else if helper.name == "withDefaults" && preserve_with_defaults_docs {
            push_lib_text(ts, WITH_DEFAULTS_DOCS_EMBEDDED);
        } else {
            // The documented `withDefaults` infers its boolean keys from the
            // `__DefineProps` alias. A hoisted `defineProps` returns the shared
            // alias, so a module that keeps a local owner alias declares both
            // macros against the alias this scope resolves.
            let embedded = !hoisted
                || preserve_with_defaults_docs
                    && plan.module_local_props
                    && helper.name == "defineProps";
            push_lib_text(
                ts,
                if embedded {
                    helper.embedded
                } else {
                    helper.hoisted
                },
            );
        }
    }
    ts.push_str("  // Mark compiler macros as used\n  ");
    let mut first = true;
    for helper in SETUP_MACRO_HELPERS {
        if shadowed.contains(helper.name) {
            continue;
        }
        if !first {
            ts.push(' ');
        }
        append!(*ts, "void {};", helper.name);
        first = false;
    }
}

fn shadowed_helpers(
    parses: Option<&ScriptParses<'_>>,
    summary: &Croquis,
    source: Option<&str>,
    preserve_event_navigation: bool,
    configured_global_template_ref: crate::virtual_ts::TemplateRefOwnership,
) -> SetupHelperPlan {
    let mut plan = SetupHelperPlan {
        shadowed: FxHashSet::default(),
        macro_results: Vec::new(),
        emit_calls: Vec::new(),
        template_refs: TemplateRefUsage::default(),
        script_jsx_refs: Vec::new(),
        // Escapes may spell the identifier or imported name without its literal
        // bytes. Keep this conservative even when recovery cannot build an AST.
        active_template_ref: source.is_some_and(|source| {
            source.contains("useTemplateRef") || source.as_bytes().contains(&b'\\')
        }),
        with_defaults_docs: false,
        module_local_props: false,
        runtime_null_props: None,
    };
    if !SETUP_MACRO_HELPERS
        .iter()
        .any(|helper| crate::virtual_ts::script_facts::contains_binding(summary, helper.name))
        && summary.macros.define_props().is_none()
        && summary.macros.define_emits().is_none()
        && !plan.active_template_ref
    {
        return plan;
    }
    let Some(source) = source else {
        return plan;
    };
    // This is a runtime composable, not a compiler macro. Never invent or
    // replace its ambient contract: custom globals and missing imports must
    // keep their authored types and diagnostics, including parser recovery.
    if plan.active_template_ref {
        plan.shadowed.insert(CompactString::from("useTemplateRef"));
    }
    let read = |parsed: &ParserReturn<'_>| {
        read_helpers(
            parses,
            plan,
            parsed,
            summary,
            source,
            preserve_event_navigation,
            configured_global_template_ref,
        )
    };
    with_shared_parse(parses, source, SourceType::ts(), |parsed| {
        if parsed.panicked || !parsed.diagnostics.is_empty() {
            with_shared_parse(parses, source, SourceType::tsx(), read)
        } else {
            read(parsed)
        }
    })
}

fn read_helpers(
    parses: Option<&ScriptParses<'_>>,
    mut plan: SetupHelperPlan,
    parsed: &ParserReturn<'_>,
    summary: &Croquis,
    source: &str,
    preserve_event_navigation: bool,
    configured_global_template_ref: crate::virtual_ts::TemplateRefOwnership,
) -> SetupHelperPlan {
    if parsed.panicked {
        if plan.active_template_ref {
            plan.template_refs =
                recovered_template_refs(parses, source, configured_global_template_ref);
        }
        return plan;
    }
    let built = SemanticBuilder::new().build(&parsed.program);
    let scoping = built.semantic.scoping();
    for symbol in scoping.symbol_ids() {
        if scoping.symbol_scope_id(symbol) == scoping.root_scope_id()
            && scoping.symbol_flags(symbol).is_value()
            && SETUP_MACRO_HELPERS
                .iter()
                .any(|helper| helper.name == scoping.symbol_name(symbol))
        {
            plan.shadowed
                .insert(CompactString::from(scoping.symbol_name(symbol)));
        }
    }
    if plan.active_template_ref {
        plan.template_refs = TemplateRefUsage::collect(
            &parsed.program,
            scoping,
            source,
            configured_global_template_ref,
        );
        // Only the TSX parse of a script can hold JSX.
        if plan.template_refs.needs_registry() && parsed.program.source_type.is_jsx() {
            plan.script_jsx_refs = super::script_jsx_refs::collect(&parsed.program);
        }
    }
    if !plan.shadowed.contains("defineProps")
        && parsed.diagnostics.is_empty()
        && built.diagnostics.is_empty()
    {
        plan.runtime_null_props = super::runtime_null_props::keys(&parsed.program, summary);
    }
    plan.macro_results = super::macro_results::collect(&parsed.program, &plan.shadowed, summary);
    if preserve_event_navigation && parsed.diagnostics.is_empty() && built.diagnostics.is_empty() {
        plan.emit_calls = super::emit_navigation::collect(
            &parsed.program,
            scoping,
            source,
            &plan.shadowed,
            summary,
        );
    }
    plan
}

/// While the script has a syntax error, infer the `useTemplateRef` calls of
/// the parse the analyzer recovers, as its other script facts do.
fn recovered_template_refs(
    parses: Option<&ScriptParses<'_>>,
    source: &str,
    ownership: crate::virtual_ts::TemplateRefOwnership,
) -> TemplateRefUsage {
    with_shared_program_for_analysis(parses, source, SourceType::ts(), |parsed| {
        if parsed.panicked {
            return TemplateRefUsage::default();
        }
        let built = SemanticBuilder::new().build(&parsed.program);
        TemplateRefUsage::collect(&parsed.program, built.semantic.scoping(), source, ownership)
            .without_key_checks()
    })
}

const GENERIC_PROPS_HOISTED: &str = r#"  const defineProps = __vize_defineProps as {
    <_T = unknown>(): __DefineProps<__LooseRequired<_T>, Extract<$DefinePropsBooleanKeys<_T>, keyof __LooseRequired<_T>>>;
    <const _T extends readonly string[]>(_props: _T): { [K in _T[number]]?: any };
    <const _T extends Record<string, any>>(_props: _T): __RuntimePropShape<_T>;
  };
"#;
const GENERIC_PROPS_EMBEDDED: &str = r#"  function defineProps<_T = unknown>(): __DefineProps<__LooseRequired<_T>, Extract<$DefinePropsBooleanKeys<_T>, keyof __LooseRequired<_T>>>;
  function defineProps<const _T extends readonly string[]>(_props: _T): { [K in _T[number]]?: any };
  function defineProps<const _T extends Record<string, any>>(_props: _T): __RuntimePropShape<_T>;
  function defineProps(_props?: any) { void _props; return undefined as any; }
"#;

#[cfg(test)]
mod template_ref_fallback_tests {
    use super::{
        SETUP_MACRO_HELPERS, SetupHelperPlan, VUE_SETUP_HELPERS, VUE_SETUP_HELPERS_HOISTED, emit,
    };

    #[test]
    fn possible_global_ref_calls_never_receive_an_invented_runtime_contract() {
        for source in [
            "function nested() { useTemplateRef<unknown>('missing'); }",
            "function nested() { useTemplateRef<never>('missing'); }",
            "function nested() { useTemplateRe\\u0066<unknown>('missing'); }",
            "const target = useTemplateRef<unknown>(",
        ] {
            let plan = SetupHelperPlan::collect(
                &vize_semantic::Croquis::default(),
                Some(source),
                false,
                Default::default(),
            );
            for hoisted in [false, true] {
                let mut generated = crate::virtual_ts::TextBuf::default();
                emit(&mut generated, &plan, hoisted, false, false, false);
                let helper = SETUP_MACRO_HELPERS
                    .iter()
                    .find(|helper| helper.name == "useTemplateRef")
                    .unwrap();
                let expected = if hoisted {
                    VUE_SETUP_HELPERS_HOISTED
                } else {
                    VUE_SETUP_HELPERS
                }
                .replace(
                    if hoisted {
                        helper.hoisted
                    } else {
                        helper.embedded
                    },
                    "",
                )
                .replace(" void useTemplateRef;", "");
                assert_eq!(generated, expected);
            }
        }
    }

    #[test]
    fn unrelated_document_helper_packets_remain_byte_identical() {
        let plan = SetupHelperPlan::collect(
            &vize_semantic::Croquis::default(),
            Some("const count = 1;"),
            false,
            Default::default(),
        );
        let mut generated = crate::virtual_ts::TextBuf::default();
        emit(&mut generated, &plan, false, false, false, false);
        assert_eq!(generated, VUE_SETUP_HELPERS);
    }
}
