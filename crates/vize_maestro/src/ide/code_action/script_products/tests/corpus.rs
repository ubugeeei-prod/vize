use super::*;

#[test]
#[ignore = "exact original-source setup facts and complete packets at original script occurrences"]
fn original_setup_action_packets() {
    let inputs = std::fs::read(std::env::var_os("VIZE_SETUP_ACTION_INPUTS").unwrap()).unwrap();
    let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let state = ServerState::new();
    let mut files = 0;
    let mut no_owner = 0;
    let mut refused = 0;
    let mut admitted = 0;
    let mut queries = 0;
    let mut packets = 0;
    let mut invalid = 0;
    for path in inputs.split(|byte| *byte == 0).filter(|p| !p.is_empty()) {
        let path = std::str::from_utf8(path).unwrap();
        let bytes = std::fs::read(root.join(path)).unwrap();
        let Ok(source) = std::str::from_utf8(&bytes) else {
            invalid += 1;
            continue;
        };
        files += 1;
        let uri = Url::parse(&format!("file:///setup-actions/{files}.vue")).unwrap();
        let ctx = IdeContext::testing(&state, &uri, 0, source.into());
        let arena = Allocator::default();
        let Some(owner) = produce(&arena, &ctx.content) else {
            no_owner += 1;
            continue;
        };
        let Ok(products) = SetupActionProducts::new(&ctx, &owner) else {
            refused += 1;
            continue;
        };
        admitted += 1;
        let descriptor = ctx.descriptor().unwrap();
        let names = owner
            .l2ir()
            .bindings()
            .filter_map(|b| b.declaration().map(|d| d.name.as_str()))
            .chain(owner.l2ir().references().iter().map(|r| r.name.as_str()))
            .chain(core::iter::once("__vize_unbound_action_probe"));
        for name in names {
            assert_eq!(
                products.declares(name),
                super::super::super::script_bindings::sfc_script_declares(descriptor, name),
                "{path}: {name}"
            );
            assert_eq!(
                products.is_reactive_ref(name),
                super::super::super::ref_value::is_reactive_ref_in_script(&ctx, name, None),
                "{path}: {name}"
            );
            queries += 1;
        }
        let offsets = owner
            .l2ir()
            .bindings()
            .filter_map(|b| b.declaration().map(|d| d.span.start as usize))
            .chain(
                owner
                    .l2ir()
                    .references()
                    .iter()
                    .map(|r| r.span.start as usize),
            );
        for offset in offsets {
            let at = IdeContext::with_content(&state, &uri, offset, ctx.content.clone());
            compare(&at, &owner);
            packets += 1;
        }
    }
    eprintln!(
        "setup_action_corpus files={files} no_owner={no_owner} refused={refused} admitted={admitted} queries={queries} packets={packets} invalid={invalid}"
    );
    assert!(files > 0 && admitted > 0 && queries > 0 && packets > 0);
}
