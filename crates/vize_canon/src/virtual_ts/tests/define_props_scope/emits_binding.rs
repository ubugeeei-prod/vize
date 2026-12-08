//! `Emits` is the public name of the generated emit contract, and also a name
//! SFCs bind themselves. The authored binding is the contract only while
//! `defineEmits<Emits>()` names it from module scope and no model adds an
//! event; otherwise the contract is declared beside it as `$ResolvedEmits`.

use super::public_types::{generate, module_tail};

/// The contract alias, its re-export and the listener props read from it.
fn contract(code: &str) -> Vec<&str> {
    const HEADS: [&str; 4] = [
        "export type Emits",
        "export type { $ResolvedEmits",
        "type $ResolvedEmits",
        "type $StaticEmitProps",
    ];
    module_tail(code)
        .lines()
        .map(str::trim)
        .filter(|line| HEADS.iter().any(|head| line.starts_with(head)))
        .collect()
}

#[test]
fn an_imported_emits_type_is_the_contract_without_a_second_declaration() {
    let code = generate(
        "import type { Emits } from './events';\nconst emit = defineEmits<Emits>();\nvoid emit;\n",
        None,
    );
    assert_eq!(
        contract(&code),
        ["type $StaticEmitProps = __EmitProps<Emits>;"],
        "{code}"
    );
}

#[test]
fn an_authored_emits_type_named_by_define_emits_stays_the_contract() {
    let code = generate(
        "type Emits = { change: [value: string] };\nconst emit = defineEmits<Emits>();\nvoid emit;\n",
        None,
    );
    assert_eq!(
        contract(&code),
        ["type $StaticEmitProps = __EmitProps<Emits>;"],
        "{code}"
    );
}

#[test]
fn a_model_declares_the_contract_beside_the_authored_emits_type() {
    let code = generate(
        "type Emits = { change: [value: string] };\nconst emit = defineEmits<Emits>();\nconst model = defineModel<string>({ required: true });\nvoid emit; void model;\n",
        None,
    );
    assert_eq!(
        contract(&code),
        [
            "type $ResolvedEmits = (Emits) extends (...args: any[]) => any ? __EmitFn<Emits> & __EmitFn<{",
            "type $StaticEmitProps = __EmitProps<$ResolvedEmits>;",
        ],
        "{code}"
    );
}

#[test]
fn an_intersection_with_the_authored_emits_type_is_the_whole_contract() {
    let code = generate(
        "interface Emits { (event: 'change', value: string): void }\nconst emit = defineEmits<Emits & { (event: 'close'): void }>();\nvoid emit;\n",
        None,
    );
    assert_eq!(
        contract(&code),
        [
            "type $ResolvedEmits = Emits & { (event: 'close'): void };",
            "type $StaticEmitProps = __EmitProps<$ResolvedEmits>;",
        ],
        "{code}"
    );
}

#[test]
fn an_unrelated_emits_import_does_not_become_the_contract() {
    let code = generate(
        "import { Emits } from './events';\nconst emit = defineEmits<{ go: [target: string] }>();\nemit('go', Emits.ready);\n",
        None,
    );
    assert_eq!(
        contract(&code),
        [
            "type $ResolvedEmits = { go: [target: string] };",
            "type $StaticEmitProps = __EmitProps<$ResolvedEmits>;",
        ],
        "{code}"
    );
}

#[test]
fn a_generic_setup_instantiates_the_authored_emits_type_per_parameter() {
    let code = generate(
        "type Emits = { pick: [value: T] };\nconst emit = defineEmits<Emits>();\nvoid emit;\n",
        Some("T extends string"),
    );
    assert_eq!(
        contract(&code),
        [
            "type $ResolvedEmits<T extends string = any> = Awaited<ReturnType<typeof __setup<T>>>[\"__vize_typed_emits\"];",
            "type $StaticEmitProps = __EmitProps<$ResolvedEmits>;",
        ],
        "{code}"
    );
}

#[test]
fn a_component_without_an_emits_binding_exports_the_contract() {
    let code = generate(
        "const emit = defineEmits<{ go: [target: string] }>();\nvoid emit;\n",
        None,
    );
    assert_eq!(
        contract(&code),
        [
            "export type Emits = { go: [target: string] };",
            "type $StaticEmitProps = __EmitProps<Emits>;",
        ],
        "{code}"
    );
}
