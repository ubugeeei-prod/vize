//! Native declarations and compiler-only absence evidence have distinct contracts.

use vize_ir_l1::embed::{
    EmbedSource,
    syntax::{ProgramOptions, parse_program_once},
};
use vize_ir_l2::file::ScriptUnit;
use vize_ir_l2::framework::vue::{
    ComponentOptions, ComponentShape, OptionKey, OptionMember, OptionMemberKind as Kind,
    OptionsAnalysis, OptionsBindingAnalysis, OptionsBindingObserver, OptionsCheckpoint,
    OptionsObserver,
};
use vize_ir_l2::lang::js::{
    CallEvent, DeclaredEvent, L2IrObserver, L2IrProducer, ProgramInput, ProgramScope,
    StatementEvent,
};
use vize_ir_l2::resolution::ResolutionErrorKind;
use vize_shared_lib::{Allocator, Lang, SourceRoot, Span};

struct Transactional<'a>(OptionsObserver<'a>, OptionsBindingObserver<'a>);

impl<'a> L2IrObserver<'a> for Transactional<'a> {
    type Checkpoint = (OptionsCheckpoint, OptionsCheckpoint);
    fn unit(&mut self, unit: &ScriptUnit) {
        self.0.unit(unit);
        self.1.unit(unit);
    }
    fn statement(&mut self, event: StatementEvent<'_, 'a>) {
        let checkpoint = self.checkpoint();
        let replay = || StatementEvent {
            unit: event.unit,
            scope: event.scope,
            span: event.span,
            statement: event.statement,
        };
        self.0.statement(replay());
        self.1.statement(replay());
        self.rollback(checkpoint);
        self.0.statement(replay());
        self.1.statement(replay());
    }
    fn declared(&mut self, event: DeclaredEvent<'_, 'a>) {
        self.0.declared(DeclaredEvent {
            declaration: event.declaration,
            initializer: event.initializer,
        });
        self.1.declared(event);
    }
    fn checkpoint(&self) -> Self::Checkpoint {
        (self.0.checkpoint(), self.1.checkpoint())
    }
    fn rollback(&mut self, checkpoint: Self::Checkpoint) {
        self.0.rollback(checkpoint.0);
        self.1.rollback(checkpoint.1);
    }
    fn call(&mut self, event: CallEvent<'_, 'a>) -> Result<(), ResolutionErrorKind> {
        self.0.call(CallEvent {
            unit: event.unit,
            scope: event.scope,
            span: event.span,
            call: event.call,
        })?;
        self.1.call(event)
    }
}

fn observe(source: &str) -> (OptionsAnalysis, OptionsBindingAnalysis) {
    observe_projection(source, None)
}

fn observe_projection(
    source: &str,
    expected: Option<(ComponentOptions, ComponentOptions, &'static str)>,
) -> (OptionsAnalysis, OptionsBindingAnalysis) {
    let arena = Allocator::default();
    let root = SourceRoot::new(source).unwrap();
    let syntax = parse_program_once(
        &arena,
        EmbedSource::authored(source, root.whole_block().span()).unwrap(),
        ProgramOptions::module(Lang::Js),
    );
    let input =
        ProgramInput::checked(syntax.admitted_program().unwrap(), root.whole_block(), 0).unwrap();
    let mut observer = Transactional(OptionsObserver::new(), OptionsBindingObserver::new());
    L2IrProducer::new(&arena, source)
        .unwrap()
        .program_observed(input, ProgramScope::Nested, &mut observer)
        .unwrap();
    let native_debug = format!("{:?}", observer.0);
    let tracked_debug = format!("{:?}", observer.1);
    if expected.is_none() {
        assert_eq!(
            tracked_debug
                .strip_prefix("OptionsBindingObserver(")
                .and_then(|s| s.strip_suffix(')')),
            Some(native_debug.as_str()),
            "raw reads and native Debug changed for {source}"
        );
    }
    let native = observer.0.finish().unwrap();
    let bindings = observer.1.finish().unwrap();
    if let Some((full_native, full_projection, uncertainty)) = expected {
        assert_eq!(native.component(), Some(&full_native));
        assert_eq!(bindings.component(), Some(&full_projection));
        assert_eq!(
            format!("{native:?}"),
            format!("OptionsAnalysis {{ component: Some({full_native:?}) }}")
        );
        assert_eq!(
            format!("{bindings:?}"),
            format!(
                "OptionsBindingAnalysis {{ analysis: OptionsAnalysis {{ component: Some({full_projection:?}) }}, uncertainty: {uncertainty} }}"
            )
        );
    }
    (native, bindings)
}

fn names<'a>(
    source: &'a str,
    component: &vize_ir_l2::framework::vue::ComponentOptions,
    kind: Kind,
) -> Vec<&'a str> {
    component
        .members
        .iter()
        .filter(|member| member.kind == kind)
        .map(|member| {
            source
                .get(member.name.start as usize..member.name.end as usize)
                .unwrap()
        })
        .collect()
}

#[test]
fn partial_keys_block_lower_groups_but_keep_known_same_group_keys() {
    for returned in [
        "{...JSON.parse('{\"value\":3}')}",
        "{known:2,...JSON.parse('{\"value\":3}')}",
        "{[JSON.parse('\"value\"')]:3}",
    ] {
        let source =
            format!("export default {{props:{{value:{{default:1}}}},data(){{return {returned}}}}}");
        let (native, bindings) = observe(&source);
        assert_eq!(native.component(), bindings.component());
        assert!(!bindings.permits_binding(Kind::Prop));
        assert!(bindings.permits_binding(Kind::Data));
        assert!(bindings.permits_binding(Kind::Setup));
    }
    let source = "export default {props:{value:{default:1}},data(){return {value:3}},setup(){return {known:2,...JSON.parse('{\"value\":4}')}}}";
    let (native, bindings) = observe(source);
    assert_eq!(native.component(), bindings.component());
    assert_eq!(
        names(source, bindings.component().unwrap(), Kind::Data),
        ["value"]
    );
    assert!(!bindings.permits_binding(Kind::Data));
    assert!(!bindings.permits_binding(Kind::Prop));
    assert!(bindings.permits_binding(Kind::Setup));
}

#[test]
fn unproven_selection_drops_only_that_owners_group_contribution() {
    for body in [
        "if(JSON.parse('true'))return opaque;return known",
        "return opaque;return known",
        "return;return known",
    ] {
        let source = format!(
            "const opaque=JSON.parse('{{\"other\":3}}');const known={{value:2}};export default {{props:{{value:{{default:1}}}},data(){{{body}}},mixins:[{{data(){{return {{mixin:4}}}}}}]}}"
        );
        let (native, bindings) = observe(&source);
        assert_eq!(
            names(&source, native.component().unwrap(), Kind::Data),
            ["value", "mixin"]
        );
        assert_eq!(
            names(&source, bindings.component().unwrap(), Kind::Data),
            ["mixin"]
        );
        assert!(!bindings.permits_binding(Kind::Prop));
        assert!(bindings.permits_binding(Kind::Data));
    }
}

#[test]
fn no_return_non_object_and_unread_calls_are_distinct_from_known_empty() {
    for body in ["", "return 0", "return JSON.parse('{\"value\":3}')"] {
        let source = format!("export default {{props:{{value:{{default:1}}}},data(){{{body}}}}}");
        let (_, bindings) = observe(&source);
        assert!(!bindings.permits_binding(Kind::Prop));
    }
    for body in ["return {}", "const state={};return state"] {
        let source = format!("export default {{props:{{value:{{default:1}}}},data(){{{body}}}}}");
        let (native, bindings) = observe(&source);
        assert_eq!(native.component(), bindings.component());
        assert!(bindings.permits_binding(Kind::Prop));
    }
}

#[test]
fn outer_unknown_properties_and_unresolved_composition_block_lower_accesses() {
    for suffix in [
        "...opaque",
        "[JSON.parse('\"data\"')](){return {value:3}}",
        "mixins:[...opaque]",
    ] {
        let source = format!(
            "const opaque=JSON.parse('{{}}');export default {{props:{{value:{{default:1}}}},data(){{return {{known:2}}}},{suffix}}}"
        );
        let (_, bindings) = observe(&source);
        assert!(!bindings.permits_binding(Kind::Prop), "{suffix}");
        assert!(!bindings.permits_binding(Kind::Data), "{suffix}");
    }
}

#[test]
fn unresolved_named_composition_cannot_supply_active_setup_state() {
    for composition in ["mixins:[opaque]", "extends:opaque"] {
        for groups in [
            "props:{value:{default:1}},data(){return {value:3}}",
            "data(){return {value:3}},props:{value:{default:1}}",
        ] {
            let source = format!(
                "import opaque from './mixin.js';export default {{{groups},{composition}}}"
            );
            let (native, bindings) = observe(&source);
            assert_eq!(native.component(), bindings.component());
            assert_eq!(
                names(&source, bindings.component().unwrap(), Kind::Data),
                ["value"]
            );
            assert!(!bindings.permits_binding(Kind::Prop));
            assert!(bindings.permits_binding(Kind::Data));
            assert!(bindings.permits_binding(Kind::Setup));
        }
        let source = format!(
            "import opaque from './mixin.js';export default {{data(){{return {{value:3}}}},setup(){{return JSON.parse('{{\"value\":4}}')}},{composition}}}"
        );
        let (_, bindings) = observe(&source);
        assert!(!bindings.permits_binding(Kind::Prop));
        assert!(!bindings.permits_binding(Kind::Data));
        assert!(bindings.permits_binding(Kind::Setup));
    }
}

#[test]
fn duplicate_groups_and_later_opaque_aliases_are_not_runtime_certificates() {
    let source = "export default {props:{value:{default:1}},data(){return {value:2}},data(){return {other:3}}}";
    let (native, bindings) = observe(source);
    assert_eq!(
        names(source, native.component().unwrap(), Kind::Data),
        ["value"]
    );
    assert!(names(source, bindings.component().unwrap(), Kind::Data).is_empty());
    assert!(!bindings.permits_binding(Kind::Prop));
    let source = "var state={value:2};var state=JSON.parse('{\"other\":3}');export default {props:{value:{default:1}},data(){return state}}";
    let (native, bindings) = observe(source);
    assert_eq!(
        names(source, native.component().unwrap(), Kind::Data),
        ["value"]
    );
    assert!(names(source, bindings.component().unwrap(), Kind::Data).is_empty());
    assert!(!bindings.permits_binding(Kind::Prop));
}

#[test]
fn unused_partial_objects_and_transparent_scopes_do_not_poison_known_groups() {
    for prefix in [
        "{const unrelated=2;}",
        "class Unrelated{}",
        "function nested(){return {unrelated:2}}",
    ] {
        let source = format!(
            "const unused={{...JSON.parse('{{}}')}};const state={{value:2}};export default {{props:{{other:{{default:1}}}},data(){{{prefix}return state}},mixins:[]}}"
        );
        let (native, bindings) = observe(&source);
        assert_eq!(native.component(), bindings.component());
        assert!(bindings.permits_binding(Kind::Prop));
        assert_eq!(
            names(&source, bindings.component().unwrap(), Kind::Data),
            ["value"]
        );
    }
}

#[test]
fn component_alias_snapshots_never_select_the_final_redeclarations_object() {
    for source in [
        "var Original={props:{value:{default:1}}};const Alias=Original;var Original={data(){return {value:3}}};export default Alias",
        "var Original=JSON.parse('{\"props\":{\"value\":{\"default\":1}}}');const Alias=Original;var Original={data(){return {value:3}}};export default Alias",
        "var Original={props:{value:{default:1}}};const First=Original;const Alias=First;var Original={data(){return {value:3}}};export default Alias",
        "var Original={props:{value:{default:1}}};const Before=Original;var Original={data(){return {value:3}}};const After=Original;export default After",
    ] {
        let (_, bindings) = observe(source);
        assert!(!bindings.permits_binding(Kind::Prop), "{source}");
        assert!(!bindings.permits_binding(Kind::Data), "{source}");
    }
    for source in [
        "const Shared={props:{value:{default:1}}};var Other=Shared;var Other=JSON.parse('{}');export default Shared",
        "var Other={data(){return {other:2}}};var Other=JSON.parse('{}');export default {props:{value:{default:1}}}",
        "const Shared={props:{value:{default:1}}};const Alias=Shared;export default Alias",
    ] {
        let (native, bindings) = observe(source);
        assert_eq!(native.component(), bindings.component());
        assert!(bindings.permits_binding(Kind::Prop), "{source}");
    }
}

fn key(source: &str, spelling: &str, last: bool) -> OptionKey {
    let at = if last {
        source.rfind(spelling)
    } else {
        source.find(spelling)
    }
    .unwrap();
    let start = u32::try_from(at).unwrap();
    let end = u32::try_from(at + spelling.len()).unwrap();
    let key = Span::new(start, end);
    let quoted = spelling.starts_with("'") || spelling.starts_with('"');
    OptionKey {
        name: if quoted {
            Span::new(start + 1, end - 1)
        } else {
            key
        },
        key,
    }
}

fn complete_component(
    source: &str,
    proto_option: bool,
    proto_member: bool,
    known: bool,
) -> ComponentOptions {
    let start = source.find("export default {").unwrap() + "export default ".len();
    let owner = Span::new(
        u32::try_from(start).unwrap(),
        u32::try_from(source.len()).unwrap(),
    );
    let mut option_keys = vec![key(source, "props", false), key(source, "data", true)];
    if proto_option {
        option_keys.push(key(source, "__proto__", false));
    }
    option_keys.sort_by_key(|key| key.key.start);
    let prop = key(source, "value", false);
    let mut members = vec![OptionMember {
        kind: Kind::Prop,
        name: prop.name,
        key: prop.key,
        owner,
    }];
    if proto_member {
        let quoted = source.contains("'__proto__':");
        let proto = key(
            source,
            if quoted { "'__proto__'" } else { "__proto__" },
            true,
        );
        members.push(OptionMember {
            kind: Kind::Data,
            name: proto.name,
            key: proto.key,
            owner,
        });
    }
    if known {
        let known = key(source, "known", true);
        members.push(OptionMember {
            kind: Kind::Data,
            name: known.name,
            key: known.key,
            owner,
        });
    }
    ComponentOptions {
        shape: ComponentShape::Options,
        declaration: owner,
        option_keys,
        members,
        escaped: vec![],
    }
}

#[test]
fn exact_prototype_setters_have_explicit_full_native_and_projection_packets() {
    for (label, property, preamble, setter, computed) in [
        ("bare", "__proto__:{prototypeValue:3}", "", true, false),
        ("quoted", "'__proto__':{prototypeValue:3}", "", true, false),
        ("shorthand", "__proto__", "const __proto__=7;", false, false),
        ("computed", "['__proto__']:7", "", false, true),
        ("getter", "get __proto__(){return 7}", "", false, false),
        ("setter", "set __proto__(next){}", "", false, false),
        ("method", "__proto__(){return 7}", "", false, false),
    ] {
        for named in [false, true] {
            let object = format!("{{{property},known:2}}");
            let body = if named {
                format!("const state={object};return state")
            } else {
                format!("return {object}")
            };
            let source = format!(
                "{preamble}export default {{props:{{value:{{default:1}}}},data(){{{body}}}}}"
            );
            let admitted = !named || (!setter && !computed);
            let full_native = complete_component(&source, false, admitted && !computed, admitted);
            let full_projection =
                complete_component(&source, false, admitted && !setter && !computed, admitted);
            if setter && !named {
                let (_, bindings) =
                    observe_projection(&source, Some((full_native, full_projection, "Data")));
                assert!(!bindings.permits_binding(Kind::Prop), "{label}");
                assert!(bindings.permits_binding(Kind::Data), "{label}");
            } else {
                let (native, bindings) = observe(&source);
                assert_eq!(
                    native.component(),
                    Some(&full_native),
                    "{label} named={named}"
                );
                assert_eq!(
                    bindings.component(),
                    Some(&full_projection),
                    "{label} named={named}"
                );
            }
        }
    }
    let source = "export default {__proto__:{data(){return {inherited:3}}},props:{value:{default:1}},data(){return {known:2}}}";
    let native = complete_component(source, true, false, true);
    let projection = complete_component(source, false, false, true);
    let (_, bindings) = observe_projection(source, Some((native, projection, "Setup")));
    assert!(!bindings.permits_binding(Kind::Data));
}

#[test]
fn unresolved_props_block_only_lower_receivers_and_never_downgrade_data() {
    let source = "var defs={value:{default:1}};var defs=JSON.parse('{\"value\":{\"default\":1}}');export default {props:defs,methods:{value(){return 2}}}";
    let (native, bindings) = observe(source);
    assert_eq!(
        names(source, native.component().unwrap(), Kind::Prop),
        ["value"]
    );
    assert!(names(source, bindings.component().unwrap(), Kind::Prop).is_empty());
    assert_eq!(
        names(source, bindings.component().unwrap(), Kind::Method),
        ["value"]
    );
    for kind in [Kind::Method, Kind::Computed, Kind::Inject] {
        assert!(!bindings.permits_binding(kind));
    }
    for kind in [Kind::Prop, Kind::Data, Kind::AsyncData, Kind::Setup] {
        assert!(bindings.permits_binding(kind));
    }
    for source in [
        "const defs=JSON.parse('{\"value\":{\"default\":1}}');export default {props:defs,data(){return JSON.parse('{\"value\":3}')},mixins:[{props:{value:{default:1}}}]}",
        "const defs=JSON.parse('{\"value\":{\"default\":1}}');export default {props:{value:{default:1}},data(){return JSON.parse('{\"value\":3}')},mixins:[{props:defs}]}",
    ] {
        let (_, bindings) = observe(source);
        assert!(!bindings.permits_binding(Kind::Prop));
        assert!(bindings.permits_binding(Kind::Data));
    }
    for source in [
        "export default {methods:{value(){return 2}}}",
        "export default {props:{},methods:{value(){return 2}}}",
    ] {
        let (_, bindings) = observe(source);
        assert!(bindings.permits_binding(Kind::Method));
    }
}
