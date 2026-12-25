use super::*;

#[test]
fn unbound_names_keep_their_spelling() {
    let parameters = GenericParameters::parse("T extends string");
    let _binding = bind_names(Some(&parameters), []);
    assert_eq!(declared("Props"), "Props");
    assert_eq!(cstr!("{}", export_type("Props")), "export type Props");
    assert_eq!(
        cstr!("{}", setup_return("<T>")),
        "Awaited<ReturnType<typeof __setup<T>>>"
    );
    assert_eq!(lib("Record"), "Record");
    assert_eq!(helper("$PublicEmit", &[""]), "$PublicEmit");
    let mut ts = crate::virtual_ts::TextBuf::default();
    reexport(&mut ts, "Props");
    emit_forwarded_helpers(&mut ts);
    assert_eq!(ts, "");
}

#[test]
fn bound_names_take_fresh_spellings() {
    let parameters =
        GenericParameters::parse("Props, Props_1, Record, $PublicEmit, $NativeElement");
    let _binding = bind_names(Some(&parameters), ["Props_3"]);
    assert_eq!(declared("Props"), "Props_2");
    assert_eq!(cstr!("{}", export_type("Props")), "type Props_2");
    assert_eq!(lib("Record"), "globalThis.Record");
    assert_eq!(helper("$PublicEmit", &[""]), "$PublicEmit_1");
    assert_eq!(
        helper("$NativeElement", &["PropertyKey"]),
        "$NativeElement_1"
    );
    let mut ts = crate::virtual_ts::TextBuf::default();
    reexport(&mut ts, "Props");
    emit_forwarded_helpers(&mut ts);
    assert_eq!(
        ts,
        "export type { Props_2 as Props };\ntype $PublicEmit_1<__A0> = $PublicEmit<__A0>;\ntype $NativeElement_1<__A0 extends PropertyKey> = $NativeElement<__A0>;\n"
    );
}

#[test]
fn helper_text_qualifies_only_bound_lib_references() {
    let text = "type $A<C> = $IsAny<InstanceType<C>> extends true ? C.InstanceType : $InstanceTypes<NoInfer<C>>;\n";
    let render = || {
        let mut ts = crate::virtual_ts::TextBuf::default();
        push_lib_text(&mut ts, text);
        ts
    };
    let _unbound = bind_names(None, []);
    assert_eq!(render(), text);
    let parameters = GenericParameters::parse("InstanceType");
    let _bound = bind_names(Some(&parameters), []);
    assert_eq!(
        render(),
        "type $A<C> = $IsAny<globalThis.InstanceType<C>> extends true ? C.InstanceType : $InstanceTypes<NoInfer<C>>;\n"
    );
}

#[test]
fn bindings_restore_the_outer_projection() {
    let outer = GenericParameters::parse("Emits");
    let _outer = bind_names(Some(&outer), []);
    {
        let _inner = bind_names(None, []);
        assert_eq!(declared("Emits"), "Emits");
    }
    assert_eq!(declared("Emits"), "Emits_1");
}

#[test]
fn authored_types_keep_their_spelling() {
    // `Emits` is the SFC's own declaration; no generated alias exists to rename.
    let parameters = GenericParameters::parse("Emits, Props");
    let _binding = bind_names(Some(&parameters), ["Emits", "Props_1"]);
    assert_eq!(declared("Emits"), "Emits");
    assert_eq!(declared("Props"), "Props_2");
}

#[test]
fn a_shadowed_emits_contract_takes_its_resolved_name_without_a_reexport() {
    use vize_semantic::{Analyzer, AnalyzerOptions};

    let mut analyzer = Analyzer::with_options(AnalyzerOptions::full());
    analyzer.analyze_script_setup("import { Emits } from './events';\nvoid Emits;\n");
    let summary = analyzer.finish();
    let _binding = bind(None, &summary);
    assert_eq!(declared("Emits"), "$ResolvedEmits");
    assert_eq!(cstr!("{}", export_type("Emits")), "type $ResolvedEmits");
    assert_eq!(declared("Props"), "Props");
    let mut ts = crate::virtual_ts::TextBuf::default();
    reexport(&mut ts, "Emits");
    assert_eq!(ts, "");
}

#[test]
fn the_slots_contract_takes_its_public_name() {
    use display::name_slots_with;
    let _binding = bind_names(None, []);
    assert_eq!(declared("$Slots"), "$Slots");
    name_slots_with(None, |_| false);
    assert_eq!(declared("$Slots"), "$Slots");
    name_slots_with(Some("my-dialog"), |_| false);
    assert_eq!(declared("$Slots"), "Slots");
    name_slots_with(Some("Panel"), |name| name == "Slots");
    assert_eq!(declared("$Slots"), "PanelSlots");
    name_slots_with(Some("Panel"), |name| matches!(name, "Slots" | "PanelSlots"));
    assert_eq!(declared("$Slots"), "PanelVueSlots");
    name_slots_with(Some("my-panel"), |name| {
        matches!(name, "Slots" | "MyPanelSlots" | "MyPanelVueSlots")
    });
    assert_eq!(declared("$Slots"), "MyPanelVueSlots_");
    let parameters = GenericParameters::parse("Slots");
    let _generic = bind_names(Some(&parameters), []);
    name_slots_with(Some("List"), |_| false);
    assert_eq!(declared("$Slots"), "Slots_1");
}
