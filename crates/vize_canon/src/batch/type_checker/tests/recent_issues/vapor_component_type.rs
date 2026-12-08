use super::super::{resolve_test_tsgo_binary, snapshot_project_diagnostics};
use super::real_vue::create_project_case;

macro_rules! fixture {
    ($case:literal, $file:literal) => {
        include_str!(concat!(
            "../../../../../../../tests/_fixtures/differential/typechecker/",
            $case,
            "/",
            $file
        ))
    };
}

type Diagnostic = (String, Option<u32>, String, String);

/// Type-checks a project and keeps each diagnostic's file, code, position and
/// the reason TypeScript gives last. Type names print differently from
/// vue-tsc's, so those reasons are the part that matches word for word. A
/// missing construct signature keeps only its clause: the component type it
/// names is truncated differently by each checker build.
fn check(name: &str, files: &[(&str, &str)]) -> Vec<Diagnostic> {
    let root = create_project_case(name, files);
    let diagnostics = snapshot_project_diagnostics(&root);
    let _ = std::fs::remove_dir_all(&root);
    diagnostics
        .expect("type-check Vapor SFC project")
        .iter()
        .map(|(file, code, message)| {
            let (position, _) = message.split_once(":error ").unwrap_or_default();
            let reason = message.lines().last().unwrap_or_default();
            let reason = match reason.rsplit_once("' provides ") {
                Some((_, clause)) => format!("provides {clause}"),
                None => reason.to_string(),
            };
            (file.to_string(), *code, position.to_string(), reason)
        })
        .collect()
}

fn diagnostic(file: &str, code: u32, position: &str, reason: &str) -> Diagnostic {
    (
        file.to_string(),
        Some(code),
        position.to_string(),
        reason.to_string(),
    )
}

/// vue-tsc reads a setup `vapor` attribute as a bare `generic`, so a Vapor
/// SFC exports a function that `createVaporApp` and `VaporComponent` accept,
/// with or without props, emits and required slots, and that a VDOM template
/// still checks. A VDOM SFC stays rejected, as vue-tsc 3.3.14 rejects it.
#[test]
fn vapor_sfc_default_export_is_a_vapor_component() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let diagnostics = check(
        "vapor-sfc-component-type",
        &[
            (
                "tsconfig.json",
                fixture!("vapor-sfc-component-type", "tsconfig.json.txt"),
            ),
            (
                "src/Plain.vue",
                fixture!("vapor-sfc-component-type", "Plain.vue.txt"),
            ),
            (
                "src/Typed.vue",
                fixture!("vapor-sfc-component-type", "Typed.vue.txt"),
            ),
            (
                "src/Slotted.vue",
                fixture!("vapor-sfc-component-type", "Slotted.vue.txt"),
            ),
            (
                "src/Vdom.vue",
                fixture!("vapor-sfc-component-type", "Vdom.vue.txt"),
            ),
            (
                "src/Parent.vue",
                fixture!("vapor-sfc-component-type", "Parent.vue.txt"),
            ),
            (
                "src/main.ts",
                fixture!("vapor-sfc-component-type", "main.ts.txt"),
            ),
        ],
    );
    assert_eq!(
        diagnostics,
        vec![
            diagnostic(
                "src/Parent.vue",
                2322,
                "15:11",
                "15:11:error Type 'number' is not assignable to type 'string'.",
            ),
            diagnostic(
                "src/main.ts",
                2345,
                "12:16",
                "Type '$ComponentInstance' is missing the following properties from type 'VaporComponentInstance<{} & ReservedProps & AllowedComponentProps & ComponentCustomProps, {}, StaticSlots, Record<string, any>, Block, {}>': vapor, uid, type, root, and 29 more.",
            ),
        ]
    );
}

/// A required `defineSlots` slot keeps a Vapor SFC assignable to
/// `Component`, `h` and `createVaporApp`: their context carries Vue's
/// index-signature slots, which never name a required key. vue-tsc 3.4.1
/// rejects all three. Templates and `Parameters` still check the SFC's props,
/// its context still yields the precise slots and emits, and a Vapor SFC
/// stays a function, so `InstanceType` rejects it as vue-tsc does.
#[test]
fn vapor_sfc_with_a_required_slot_is_a_component() {
    if resolve_test_tsgo_binary().is_none() {
        return;
    }
    let diagnostics = check(
        "vapor-sfc-required-slot-component",
        &[
            (
                "tsconfig.json",
                fixture!("vapor-sfc-required-slot-component", "tsconfig.json.txt"),
            ),
            (
                "src/Shell.vue",
                fixture!("vapor-sfc-required-slot-component", "Shell.vue.txt"),
            ),
            (
                "src/Optional.vue",
                fixture!("vapor-sfc-required-slot-component", "Optional.vue.txt"),
            ),
            (
                "src/Labeled.vue",
                fixture!("vapor-sfc-required-slot-component", "Labeled.vue.txt"),
            ),
            (
                "src/Parent.vue",
                fixture!("vapor-sfc-required-slot-component", "Parent.vue.txt"),
            ),
            (
                "src/main.ts",
                fixture!("vapor-sfc-required-slot-component", "main.ts.txt"),
            ),
        ],
    );
    assert_eq!(
        diagnostics,
        vec![
            diagnostic(
                "src/Parent.vue",
                2322,
                "11:13",
                "11:13:error Type 'number' is not assignable to type 'string'.",
            ),
            diagnostic(
                "src/main.ts",
                2322,
                "13:38",
                "13:38:error Type 'number' is not assignable to type 'string'.",
            ),
            diagnostic(
                "src/main.ts",
                2322,
                "20:14",
                "20:14:error Type 'number' is not assignable to type 'string'.",
            ),
            diagnostic(
                "src/main.ts",
                2344,
                "14:47",
                "provides no match for the signature 'new (...args: any): any'.",
            ),
            diagnostic(
                "src/main.ts",
                2345,
                "22:16",
                "22:16:error Argument of type 'string' is not assignable to parameter of type 'number'.",
            ),
            diagnostic(
                "src/main.ts",
                2741,
                "19:14",
                "19:14:error Property 'default' is missing in type '{}' but required in type '$Slots'.",
            ),
        ]
    );
}
