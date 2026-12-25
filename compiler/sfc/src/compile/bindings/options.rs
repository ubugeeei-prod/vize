//! The Options API members a normal `<script>` exposes to its template, read
//! from the native L2 Options API facts (#6844, S7).
//!
//! The prepared script content is parsed once by L1 with the block's `lang`
//! and the L2 Program walk runs `OptionsObserver` over it. Nothing falls back
//! to another analysis: a script the levels refuse forwards no members, and
//! its template reads them through the render context, as it does for a
//! component that declares none.

use vize_ir_l1::embed::{EmbedSource, syntax::parse_program_once};
use vize_ir_l2::framework::vue::{OptionMemberKind, OptionsBindingObserver};
use vize_ir_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};
use vize_shared_lib::{
    Allocator, FxHashMap, SourceRoot, Span, String, ToCompactString, camelize, profile,
};

use crate::compile::setup_facts::program_options;
use crate::types::{BindingMetadata, BindingType};

/// The binding of each member the template reads through the instance:
/// `props` as props, `data` and Nuxt `asyncData` as data, `computed`,
/// `methods` and `inject` as options. A name declared by several groups,
/// in the component or its mixins, binds as the instance proxy resolves it:
/// a `setup()` return (setup state, so no option binding) before `data`,
/// before `props`, before the other options. Vue 3 has no `filters`. A
/// component with an escaped string key (`'v\u0061lue'`) forwards nothing:
/// the facts do not decode it, so its group could outrank a listed member.
pub(in crate::compile) fn options_api(
    content: &str,
    lang: Option<&str>,
) -> Option<BindingMetadata> {
    profile!(
        "atelier.sfc.normal_script.options_api_bindings",
        observe(content, lang)
    )
}

fn observe(content: &str, lang: Option<&str>) -> Option<BindingMetadata> {
    let arena = Allocator::default();
    let span = Span::new(0, u32::try_from(content.len()).ok()?);
    let syntax = parse_program_once(
        &arena,
        EmbedSource::authored(content, span).ok()?,
        program_options(lang),
    );
    match from_original_program(&arena, syntax.admitted_program()?, content, lang) {
        OriginalOptionsBindings::Observed(bindings) => bindings,
        OriginalOptionsBindings::Unavailable => None,
    }
}

pub(in crate::compile) enum OriginalOptionsBindings {
    Observed(Option<BindingMetadata>),
    Unavailable,
}

/// A necessary grammar match only; admitted syntax and source authority are
/// still checked separately before any original-program facts are consumed.
pub(in crate::compile) fn original_program_profile_matches(
    source_type: oxc_span::SourceType,
    lang: Option<&str>,
) -> bool {
    source_type == program_options(lang).source_type()
}

pub(in crate::compile) fn from_original_program<'p, 'a>(
    arena: &'a Allocator,
    admitted: oxc_parser::AdmittedProgram<'p, 'a>,
    content: &'a str,
    lang: Option<&str>,
) -> OriginalOptionsBindings {
    if !original_program_profile_matches(admitted.source_type(), lang) {
        return OriginalOptionsBindings::Unavailable;
    }
    let Ok(root) = SourceRoot::new(content) else {
        return OriginalOptionsBindings::Unavailable;
    };
    let Ok(input) = ProgramInput::checked(admitted, root.whole_block(), 0) else {
        return OriginalOptionsBindings::Unavailable;
    };
    OriginalOptionsBindings::Observed(observe_input(arena, content, input))
}

fn observe_input<'a>(
    arena: &'a Allocator,
    content: &'a str,
    input: ProgramInput<'_, 'a>,
) -> Option<BindingMetadata> {
    let mut observer = OptionsBindingObserver::new();
    L2IrProducer::new(arena, content)
        .ok()?
        .program_observed(input, ProgramScope::Nested, &mut observer)
        .ok()?;
    let facts = observer.finish().ok()?;
    // Each name keeps the binding of its highest-ranked group.
    let mut ranked: FxHashMap<String, (u8, Option<BindingType>)> = FxHashMap::default();
    let component = facts.component()?;
    if !component.escaped.is_empty() {
        return None;
    }
    for member in &component.members {
        let (rank, binding) = match member.kind {
            OptionMemberKind::Setup => (3, None),
            OptionMemberKind::Data | OptionMemberKind::AsyncData => (2, Some(BindingType::Data)),
            OptionMemberKind::Prop => (1, Some(BindingType::Props)),
            OptionMemberKind::Computed | OptionMemberKind::Method | OptionMemberKind::Inject => {
                (0, Some(BindingType::Options))
            }
            OptionMemberKind::Filter => continue,
        };
        if !facts.permits_binding(member.kind) {
            continue;
        }
        let name = content.get(member.name.start as usize..member.name.end as usize)?;
        let Some(name) = template_name(name, member.kind) else {
            continue;
        };
        let entry = ranked.entry(name).or_insert((rank, binding));
        if rank > entry.0 {
            *entry = (rank, binding);
        }
    }
    let mut bindings = BindingMetadata::default();
    for (name, (_, binding)) in ranked {
        if let Some(binding) = binding {
            bindings.bindings.insert(name, binding);
        }
    }
    (!bindings.bindings.is_empty()).then_some(bindings)
}

/// The template name of a member: an ASCII identifier as written, or, for
/// a prop only, the camel case of a kebab-case name when that is one. A
/// hyphenated key of any other group is reachable only by its own spelling,
/// which no template identifier is.
fn template_name(name: &str, kind: OptionMemberKind) -> Option<String> {
    let identifier = |name: &str| {
        let mut chars = name.chars();
        chars
            .next()
            .is_some_and(|first| first.is_ascii_alphabetic() || matches!(first, '_' | '$'))
            && chars.all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '_' | '$'))
    };
    if identifier(name) {
        return Some(name.to_compact_string());
    }
    let camel = camelize(name);
    (kind == OptionMemberKind::Prop && name.contains('-') && identifier(&camel)).then_some(camel)
}

#[cfg(test)]
mod tests {
    use super::{OriginalOptionsBindings, from_original_program, options_api};
    use crate::types::BindingType;

    #[test]
    fn original_program_reuse_requires_the_exact_source_and_default_grammar() {
        use oxc_parser::{ParseOptions, Parser};
        use oxc_span::SourceType;
        use vize_shared_lib::{Allocator, String};

        let arena = Allocator::default();
        let source = "const state = { value: 1 }; export default { data() { return state } }";
        let parsed = Parser::new(arena.as_oxc(), source, SourceType::mjs()).parse_observed();
        let OriginalOptionsBindings::Observed(Some(bindings)) =
            from_original_program(&arena, parsed.admitted().unwrap(), source, None)
        else {
            panic!("clean original data facts")
        };
        assert_eq!(
            serde_json::to_value(bindings).unwrap(),
            serde_json::json!({
                "bindings": { "value": "data" }, "propsAliases": {}, "isScriptSetup": false,
            })
        );
        let foreign = String::from(source);
        assert!(!core::ptr::eq(source, foreign.as_str()));
        assert!(matches!(
            from_original_program(&arena, parsed.admitted().unwrap(), &foreign, None),
            OriginalOptionsBindings::Unavailable
        ));
        let typed = Parser::new(arena.as_oxc(), source, SourceType::ts()).parse_observed();
        assert!(matches!(
            from_original_program(&arena, typed.admitted().unwrap(), source, None),
            OriginalOptionsBindings::Unavailable
        ));
        assert!(
            matches!(
                from_original_program(&arena, typed.admitted().unwrap(), source, Some("ts")),
                OriginalOptionsBindings::Unavailable
            ),
            "an original Unambiguous request cannot become module authority"
        );
        let typed_module = Parser::new(arena.as_oxc(), source, SourceType::ts().with_module(true))
            .parse_observed();
        assert!(matches!(
            from_original_program(&arena, typed_module.admitted().unwrap(), source, Some("ts")),
            OriginalOptionsBindings::Observed(Some(_))
        ));
        let jsx = Parser::new(arena.as_oxc(), source, SourceType::jsx()).parse_observed();
        let OriginalOptionsBindings::Observed(Some(jsx_bindings)) =
            from_original_program(&arena, jsx.admitted().unwrap(), source, Some("jsx"))
        else {
            panic!("the rewrite-only JSX exclusion must not refuse standalone facts")
        };
        assert_eq!(
            serde_json::to_value(jsx_bindings).unwrap(),
            serde_json::json!({
                "bindings": { "value": "data" }, "propsAliases": {}, "isScriptSetup": false,
            })
        );
        assert_eq!(
            serde_json::to_value(options_api(source, Some("jsx"))).unwrap(),
            serde_json::json!({
                "bindings": { "value": "data" }, "propsAliases": {}, "isScriptSetup": false,
            })
        );
        let nondefault = Parser::new(arena.as_oxc(), source, SourceType::mjs())
            .with_options(ParseOptions {
                allow_return_outside_function: true,
                ..ParseOptions::default()
            })
            .parse_observed();
        assert!(matches!(
            from_original_program(&arena, nondefault.admitted().unwrap(), source, None),
            OriginalOptionsBindings::Unavailable
        ));

        let empty = "export default {}";
        let empty_parsed = Parser::new(arena.as_oxc(), empty, SourceType::mjs()).parse_observed();
        assert!(
            matches!(
                from_original_program(&arena, empty_parsed.admitted().unwrap(), empty, None),
                OriginalOptionsBindings::Observed(None)
            ),
            "clean absence is observed, not an unavailable reuse route"
        );
    }

    #[test]
    fn members_bind_by_option_group() {
        let script = "export default {
  props: ['p', 'kebab-prop'],
  inject: { i: 'key' },
  computed: { c() { return 1 } },
  methods: { m() {} },
  data() { return { d: 1, shadow: 2 } },
  asyncData() { return { n: 1 } },
  setup() { return { shadow: 3 } },
  filters: { f() {} },
}";
        let bindings = options_api(script, Some("ts")).expect("bindings");
        let read = |name: &str| bindings.bindings.get(name).copied();
        assert_eq!(read("p"), Some(BindingType::Props));
        assert_eq!(read("kebabProp"), Some(BindingType::Props));
        assert_eq!(read("i"), Some(BindingType::Options));
        assert_eq!(read("c"), Some(BindingType::Options));
        assert_eq!(read("m"), Some(BindingType::Options));
        assert_eq!(read("d"), Some(BindingType::Data));
        assert_eq!(read("n"), Some(BindingType::Data));
        assert_eq!(read("shadow"), None);
        assert_eq!(read("f"), None);
        assert_eq!(bindings.bindings.len(), 7);
    }

    #[test]
    fn a_name_binds_as_the_instance_proxy_resolves_it() {
        // Setup state, then data, then props, then the other options, whatever
        // the reading order; mixin members are read after the component's own.
        let script =
            "const Base = { data() { return { s: 1, d: 1, p: 1 } }, computed: { c() {} } };
export default {
  mixins: [Base],
  props: ['p', 'c'],
  setup() { return { s: 2 } },
  data() { return { 'kebab-data': 1 } },
}";
        let bindings = options_api(script, None).expect("bindings");
        let read = |name: &str| bindings.bindings.get(name).copied();
        assert_eq!(read("s"), None);
        assert_eq!(read("d"), Some(BindingType::Data));
        assert_eq!(read("p"), Some(BindingType::Data));
        assert_eq!(read("c"), Some(BindingType::Props));
        assert_eq!(read("kebabData"), None);
        assert_eq!(bindings.bindings.len(), 3);
    }

    #[test]
    fn a_member_hides_no_module_name_and_refusals_forward_nothing() {
        // The template reads the instance, so a module constant spelled like
        // a data member leaves the member bound, as in Vue.
        let script = "const filters = []; export default { data: () => ({ filters }) }";
        let bindings = options_api(script, None).expect("bindings");
        assert_eq!(
            bindings.bindings.get("filters").copied(),
            Some(BindingType::Data)
        );
        assert!(options_api("export default { props: ['p'", None).is_none());
        assert!(options_api("export default {}", None).is_none());
        assert!(options_api("export default factory({ props: ['p'] })", None).is_none());
        // An escaped key could be a data member that outranks the prop.
        let escaped =
            "export default { props: ['value'], data() { return { 'v\x5cu0061lue': 1 } } }";
        assert!(options_api(escaped, None).is_none());
    }
}
