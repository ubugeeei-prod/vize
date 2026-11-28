//! Native `<script setup>` binding kinds and `defineProps` destructures.
//! Croquis remains a corpus regression oracle where its behavior agrees with
//! Vue; the focused cases pin intentional `walkDeclaration` differences.

mod support {
    pub mod ui_inventory;
    pub mod vue_setup;
}

use std::collections::BTreeMap;

use support::ui_inventory::{Inventory, assert_new_ui_present, inventory};
use support::vue_setup::{corpus, observe, slice, text};
use vize_l0::{String, cstr};
use vize_l2::framework::vue::{ReactiveSource, SetupAnalysis, SetupBindingKind};

fn croquis_kind(kind: vize_relief::BindingType) -> Option<SetupBindingKind> {
    use vize_relief::BindingType;
    Some(match kind {
        BindingType::SetupConst => SetupBindingKind::SetupConst,
        BindingType::SetupLet => SetupBindingKind::SetupLet,
        BindingType::SetupRef => SetupBindingKind::SetupRef,
        BindingType::SetupMaybeRef => SetupBindingKind::SetupMaybeRef,
        BindingType::SetupReactiveConst => SetupBindingKind::SetupReactiveConst,
        BindingType::LiteralConst => SetupBindingKind::LiteralConst,
        BindingType::Props => SetupBindingKind::Props,
        _ => return None,
    })
}

/// Croquis binds every `defineProps` destructure local, rest included, as a
/// prop; Vue binds a renamed local as an aliased prop and the rest object as
/// a reactive constant (`definePropsDestructure.ts`), and so does the
/// compiler's own props pass, whose kinds reach the template.
fn croquis_view(kind: SetupBindingKind) -> SetupBindingKind {
    match kind {
        SetupBindingKind::PropsAliased => SetupBindingKind::Props,
        other => other,
    }
}

fn known_vue_kind_difference(
    native: Option<SetupBindingKind>,
    croquis: Option<SetupBindingKind>,
) -> bool {
    use SetupBindingKind::{
        LiteralConst, Props, SetupConst, SetupLet, SetupMaybeRef, SetupReactiveConst, SetupRef,
    };
    matches!(
        (native, croquis),
        (
            Some(SetupConst),
            Some(SetupMaybeRef | SetupReactiveConst | LiteralConst)
        ) | (Some(LiteralConst), Some(SetupConst))
            | (
                Some(SetupMaybeRef),
                Some(SetupConst | SetupRef | SetupReactiveConst)
            )
            | (
                Some(SetupLet),
                Some(SetupConst | SetupRef | SetupReactiveConst)
            )
            | (Some(Props), Some(SetupMaybeRef))
            | (None, Some(SetupConst))
    )
}

/// Every natively classified binding has Croquis' kind, and in files with no
/// unclassified pattern Croquis has no other binding except props read
/// without a local, which belong to the props contract.
#[test]
fn every_corpus_setup_binding_matches_croquis() {
    let (root, files) = corpus();
    let (mut compared, mut bindings, mut patterns) = (0usize, 0usize, 0usize);
    let mut mismatches = Vec::new();
    let mut intentional = BTreeMap::<String, usize>::new();
    let mut hydrated = BTreeMap::<String, usize>::new();
    let mut new_ui = BTreeMap::<String, usize>::new();
    let mut native_host = BTreeMap::<String, usize>::new();
    let mut native_runtime = BTreeMap::<String, usize>::new();
    assert_new_ui_present(&root, &files);
    for file in &files {
        let Ok(source) = std::fs::read_to_string(file) else {
            continue;
        };
        let Some((content, base, facts)) = observe(&source) else {
            continue;
        };
        let path = file.strip_prefix(&root).unwrap_or(file);
        let inventory = match inventory(path) {
            Inventory::Pinned => &mut intentional,
            Inventory::NewUi => &mut new_ui,
            Inventory::NativeHost => &mut native_host,
            Inventory::NativeRuntime => &mut native_runtime,
            Inventory::Hydrated => &mut hydrated,
        };
        let relative = path.display();
        let facts = match facts {
            Ok(facts) => facts,
            Err(refusal) => {
                mismatches.push(cstr!("{relative}: {refusal:?}"));
                continue;
            }
        };
        compared += 1;
        let oracle = vize_croquis::script_parser::parse_script_setup(&content).bindings;
        let rest = facts.props_destructure().and_then(|props| props.rest);
        let mut native = Vec::new();
        for binding in facts.bindings() {
            let name = slice(&content, base, binding.name).unwrap_or_default();
            let expected = oracle.get(&name).and_then(croquis_kind);
            let kind = if Some(binding.name) == rest {
                SetupBindingKind::Props
            } else {
                croquis_view(binding.kind)
            };
            bindings += 1;
            if expected != Some(kind) {
                if known_vue_kind_difference(Some(kind), expected) {
                    *inventory
                        .entry(cstr!("{kind:?} <- {expected:?}"))
                        .or_default() += 1;
                } else {
                    mismatches.push(cstr!(
                        "{relative}: {name} native {:?} croquis {:?}",
                        binding.kind,
                        oracle.get(&name)
                    ));
                }
            }
            native.push(name);
        }
        patterns += usize::from(!facts.unclassified().is_empty());
        if facts.unclassified().is_empty() {
            for (name, kind) in oracle.iter() {
                let setup = croquis_kind(kind).is_some_and(|kind| kind != SetupBindingKind::Props);
                if setup && !native.iter().any(|known| known == name) {
                    let expected = croquis_kind(kind);
                    if known_vue_kind_difference(None, expected) {
                        *inventory.entry(cstr!("none <- {expected:?}")).or_default() += 1;
                    } else {
                        mismatches.push(cstr!("{relative}: {name} only croquis {kind:?}"));
                    }
                }
            }
        }
    }
    eprintln!(
        "compared {bindings} bindings in {compared} setup scripts ({patterns} with unclassified props); intentional Vue differences {intentional:?}; hydrated fixture differences {hydrated:?}"
    );
    assert!(compared > 1000, "corpus shrank to {compared} setup scripts");
    assert_eq!(
        intentional,
        BTreeMap::from([
            (cstr!("LiteralConst <- Some(SetupConst)"), 4),
            // Includes the two `{ default as X }` imports from a `.vue` file
            // (lsp/inactive-imports, lsp/named-sfc-value-hover-11953) and the
            // imported Musea Art targets and gallery metadata helpers: setup
            // constants in Vue, maybe-refs in Croquis.
            (cstr!("SetupConst <- Some(SetupMaybeRef)"), 1_959),
            (cstr!("SetupConst <- Some(SetupReactiveConst)"), 5),
            (cstr!("SetupMaybeRef <- Some(SetupConst)"), 19),
            (cstr!("SetupMaybeRef <- Some(SetupReactiveConst)"), 4),
            (cstr!("SetupMaybeRef <- Some(SetupRef)"), 3),
            (cstr!("none <- Some(SetupConst)"), 22),
        ]),
        "reviewed Vue/Croquis difference inventory changed"
    );
    assert_eq!(
        new_ui,
        BTreeMap::from([(cstr!("SetupConst <- Some(SetupMaybeRef)"), 28)])
    );
    assert_eq!(
        native_host,
        BTreeMap::from([(cstr!("SetupConst <- Some(SetupMaybeRef)"), 1)])
    );
    assert_eq!(
        native_runtime,
        BTreeMap::from([(cstr!("SetupConst <- Some(SetupMaybeRef)"), 10)])
    );
    assert_eq!(mismatches, Vec::<String>::new());
}

/// `(name, kind)` of each native binding, plus the unclassified patterns.
type Kinds = (Vec<(String, SetupBindingKind)>, Vec<String>);

fn kinds(script: &str) -> Option<Kinds> {
    let source = cstr!("<script setup lang=\"ts\">{script}</script>");
    let (content, base, facts) = observe(&source)?;
    let facts = facts.ok()?;
    let bindings = facts
        .bindings()
        .iter()
        .map(|binding| {
            let name = slice(&content, base, binding.name).unwrap_or_default();
            (name, binding.kind)
        })
        .collect();
    let patterns = facts
        .unclassified()
        .iter()
        .map(|span| slice(&content, base, *span).unwrap_or_default())
        .collect();
    Some((bindings, patterns))
}

#[test]
fn binding_kinds_follow_the_compiler_rules() {
    use SetupBindingKind::{LiteralConst, Props, SetupConst, SetupLet, SetupMaybeRef, SetupRef};
    let script = "import { ref as r, type Ref } from 'vue'\nimport Child from './Child.vue'\n\
        import store from './store'\n\
        import * as api from './api'\nimport type { T } from './t'\n\
        const props = withDefaults(defineProps<{ a?: number }>(), {})\nconst model = defineModel()\n\
        const emit = defineEmits()\nconst count = r(0)\nlet state = reactive({})\nconst c = ref\n\
        const d = c(1)\nconst n = -1\nconst s = `x`\nconst o = {}\nconst f = () => 1\n\
        const m = useThing()\nlet l = 1\nfunction g() {}\nclass K {}\nenum E { A }\n\
        declare enum D { B }\nconst { x, y: [z] } = useX()\nconst [v, mods] = defineModel()\n\
        let { w } = h\nconst { p } = defineProps<{ p: string }>()";
    let expected = [
        ("r", SetupConst),
        ("Child", SetupConst),
        ("store", SetupMaybeRef),
        ("api", SetupConst),
        ("props", SetupConst),
        ("model", SetupRef),
        ("emit", SetupConst),
        ("count", SetupRef),
        ("state", SetupLet),
        ("c", SetupMaybeRef),
        ("d", SetupMaybeRef),
        ("n", LiteralConst),
        ("s", LiteralConst),
        ("o", SetupConst),
        ("f", SetupConst),
        ("m", SetupMaybeRef),
        ("l", SetupLet),
        ("g", SetupConst),
        ("K", SetupConst),
        ("E", LiteralConst),
        ("x", SetupMaybeRef),
        ("z", SetupMaybeRef),
        ("v", SetupMaybeRef),
        ("mods", SetupMaybeRef),
        ("w", SetupLet),
        ("p", Props),
    ]
    .map(|(name, kind)| (text(name), kind));
    assert_eq!(kinds(script), Some((expected.to_vec(), Vec::new())));
}

/// `(key, local, default)` of each destructured prop, sorted, plus the rest.
type Destructure = (Vec<(String, String, Option<String>)>, Option<String>);

fn native_destructure(content: &str, base: u32, facts: &SetupAnalysis) -> Option<Destructure> {
    let props = facts.props_destructure()?;
    let mut fields = props
        .fields
        .iter()
        .map(|field| {
            (
                slice(content, base, field.key).unwrap_or_default(),
                slice(content, base, field.local).unwrap_or_default(),
                field.default.and_then(|span| slice(content, base, span)),
            )
        })
        .collect::<Vec<_>>();
    fields.sort();
    let rest = props.rest.and_then(|span| slice(content, base, span));
    Some((fields, rest))
}

fn croquis_destructure(content: &str) -> Option<Destructure> {
    let parsed = vize_croquis::script_parser::parse_script_setup(content);
    let props = parsed.macros.props_destructure()?;
    let mut fields = props
        .bindings
        .iter()
        .map(|(key, binding)| {
            (
                String::from(key.as_str()),
                String::from(binding.local.as_str()),
                binding.default.as_deref().map(String::from),
            )
        })
        .collect::<Vec<_>>();
    fields.sort();
    let rest = props.rest_id.as_deref().map(String::from);
    Some((fields, rest))
}

/// Keys, locals, defaults and the rest equal Croquis' `props_destructure`.
#[test]
fn every_corpus_props_destructure_matches_croquis() {
    let (root, files) = corpus();
    let (mut compared, mut destructures) = (0usize, 0usize);
    let mut mismatches = Vec::new();
    for file in &files {
        let Ok(source) = std::fs::read_to_string(file) else {
            continue;
        };
        let Some((content, base, Ok(facts))) = observe(&source) else {
            continue;
        };
        compared += 1;
        let native = native_destructure(&content, base, &facts);
        destructures += usize::from(native.is_some());
        let oracle = croquis_destructure(&content);
        if native != oracle || !facts.unclassified().is_empty() {
            let relative = file.strip_prefix(&root).unwrap_or(file).display();
            mismatches.push(cstr!(
                "{relative}\n  native:  {native:?} {:?}\n  croquis: {oracle:?}",
                facts.unclassified()
            ));
        }
    }
    eprintln!("compared {compared} setup scripts ({destructures} props destructures)");
    assert!(
        destructures > 400,
        "corpus shrank to {destructures} destructures"
    );
    assert_eq!(mismatches, Vec::<String>::new());
}

fn destructure(script: &str) -> Option<(Destructure, Kinds)> {
    let source = cstr!("<script setup lang=\"ts\">{script}</script>");
    let (content, base, facts) = observe(&source)?;
    let facts = facts.ok()?;
    let fields = native_destructure(&content, base, &facts).unwrap_or_default();
    Some((fields, kinds(script)?))
}

#[test]
fn props_destructure_binds_locals_like_vue() {
    use SetupBindingKind::{Props, PropsAliased, SetupReactiveConst};
    let script = "const { a, b: c = 1, 'd-e': f, \"g\": g = () => 1, ...rest } =\n\
        withDefaults(defineProps<{ a: 1 }>(), {})";
    let fields = vec![
        (text("a"), text("a"), None),
        (text("b"), text("c"), Some(text("1"))),
        (text("d-e"), text("f"), None),
        (text("g"), text("g"), Some(text("() => 1"))),
    ];
    let bindings = [
        ("a", Props),
        ("c", PropsAliased),
        ("f", PropsAliased),
        ("g", Props),
        ("rest", SetupReactiveConst),
    ]
    .map(|(name, kind)| (text(name), kind));
    assert_eq!(
        destructure(script),
        Some((
            (fields, Some(text("rest"))),
            (bindings.to_vec(), Vec::new())
        ))
    );
}

/// Patterns Vue rejects, escaped keys and a second destructure stay
/// unclassified; Vue unwraps a TypeScript-wrapped `defineProps` call.
#[test]
fn unsupported_props_destructures_stay_unclassified() {
    for pattern in [
        "{ [k]: a }",
        "{ a: { b } }",
        "{ a: [b] }",
        "{ 'a\\x62': c }",
        "{ 1: d }",
    ] {
        let script = cstr!("const {pattern} = defineProps()");
        assert_eq!(
            destructure(&script),
            Some(((Vec::new(), None), (Vec::new(), vec![text(pattern)]))),
            "{pattern}"
        );
    }
    let twice = "const { a } = defineProps()\nconst { b } = defineProps()";
    assert_eq!(
        destructure(twice).map(|(_, kinds)| kinds),
        Some((
            vec![(text("a"), SetupBindingKind::Props)],
            vec![text("{ b }")]
        ))
    );
    assert_eq!(
        kinds("const { a } = defineProps() as any"),
        Some((vec![(text("a"), SetupBindingKind::Props)], Vec::new()))
    );
}

fn croquis_reactive(source: ReactiveSource) -> vize_croquis::reactivity::ReactiveKind {
    use vize_croquis::reactivity::ReactiveKind;
    match source {
        ReactiveSource::Ref | ReactiveSource::CustomRef | ReactiveSource::Model => {
            ReactiveKind::Ref
        }
        ReactiveSource::ShallowRef | ReactiveSource::TemplateRef => ReactiveKind::ShallowRef,
        ReactiveSource::Computed => ReactiveKind::Computed,
        ReactiveSource::ToRef => ReactiveKind::ToRef,
        ReactiveSource::ToRefs => ReactiveKind::ToRefs,
        ReactiveSource::Reactive => ReactiveKind::Reactive,
        ReactiveSource::ShallowReactive => ReactiveKind::ShallowReactive,
        ReactiveSource::Readonly | ReactiveSource::Props => ReactiveKind::Readonly,
        ReactiveSource::ShallowReadonly => ReactiveKind::ShallowReadonly,
    }
}

/// Every source Vue recognizes agrees with Croquis. Croquis may have extra
/// registrations for calls Vue deliberately leaves as maybe-ref or mutable.
#[test]
fn every_corpus_reactive_source_matches_croquis() {
    let (root, files) = corpus();
    let (mut compared, mut sources, mut hydrated, mut new_ui, mut native_host, mut native_runtime) =
        (0usize, 0usize, 0usize, 0usize, 0usize, 0usize);
    assert_new_ui_present(&root, &files);
    let mut mismatches = Vec::new();
    for file in &files {
        let Ok(source) = std::fs::read_to_string(file) else {
            continue;
        };
        let Some((content, base, Ok(facts))) = observe(&source) else {
            continue;
        };
        compared += 1;
        let path = file.strip_prefix(&root).unwrap_or(file);
        let mut native: Vec<(String, Option<_>)> = Vec::new();
        for binding in facts.bindings() {
            let name = slice(&content, base, binding.name).unwrap_or_default();
            native.retain(|(known, _)| *known != name);
            native.push((name, binding.source.map(croquis_reactive)));
        }
        native.retain(|(_, kind)| kind.is_some());
        let tracker = vize_croquis::script_parser::parse_script_setup(&content).reactivity;
        let mut oracle: Vec<(String, Option<_>)> = Vec::new();
        for registered in tracker.sources() {
            let name = String::from(registered.name.as_str());
            oracle.retain(|(known, _)| *known != name);
            oracle.push((name, Some(registered.kind)));
        }
        match inventory(path) {
            Inventory::Pinned => sources += native.len(),
            Inventory::NewUi => new_ui += native.len(),
            Inventory::NativeHost => native_host += native.len(),
            Inventory::NativeRuntime => native_runtime += native.len(),
            Inventory::Hydrated => hydrated += native.len(),
        }
        for (name, source) in native {
            let expected = oracle
                .iter()
                .rev()
                .find(|(known, _)| known == name)
                .and_then(|(_, source)| *source);
            if source != expected {
                let relative = path.display();
                mismatches.push(cstr!(
                    "{relative}: {name} native {source:?} croquis {expected:?}"
                ));
            }
        }
    }
    eprintln!(
        "compared {sources} reactive sources (+{hydrated} in hydrated fixtures) in {compared} setup scripts"
    );
    assert_eq!(sources, 3_194, "corpus reactive-source inventory changed");
    assert_eq!(new_ui, 29, "new UI reactive-source inventory changed");
    assert_eq!(
        native_host, 1,
        "native host reactive-source inventory changed"
    );
    assert_eq!(
        native_runtime, 1,
        "native runtime reactive-source inventory changed"
    );
    assert_eq!(mismatches, Vec::<String>::new());
}

#[test]
fn reactive_sources_follow_the_initializing_call() {
    use ReactiveSource::{Model, Props, Ref};
    let script = "import { ref as r } from 'vue'\nconst props = defineProps()\n\
        const [model, mods] = defineModel()\nconst a = r(0)\nconst b = (toRefs(props))!\n\
        const c = readonly({})\nconst d = useTemplateRef('d')\nconst e = useX()\nconst f = ref";
    let source = cstr!("<script setup lang=\"ts\">{script}</script>");
    let (content, base, facts) = observe(&source).expect("setup");
    let sources = facts
        .expect("facts")
        .bindings()
        .iter()
        .map(|binding| {
            let name = slice(&content, base, binding.name).unwrap_or_default();
            (name, binding.source)
        })
        .collect::<Vec<_>>();
    let expected = [
        ("r", None),
        ("props", Some(Props)),
        ("model", None),
        ("mods", None),
        ("a", Some(Ref)),
        ("b", None),
        ("c", None),
        ("d", None),
        ("e", None),
        ("f", None),
    ]
    .map(|(name, source)| (text(name), source));
    assert_eq!(sources, expected.to_vec());
    assert!(Model.reads_value() && Ref.reads_value());
    assert!(!Props.reads_value());
}
