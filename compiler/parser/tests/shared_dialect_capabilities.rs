//! Compatibility names must expose the shared L1 capability owner.

#[cfg(feature = "legacy")]
#[test]
fn parser_exports_are_the_shared_l1_types() {
    use vize_parser::legacy::{DirectiveArgStyle, LegacyDialectCapabilities, LegacyVueVersion};
    use vize_shared_lib::config::VueVersion;

    for version in VueVersion::ALL {
        let parser_caps: vize_ir_l1::framework::vue::LegacyDialectCapabilities =
            LegacyDialectCapabilities::for_dialect(version);
        let lowering_caps: vize_ir_l1::framework::vue::LegacyCaps =
            vize_ir_l1::framework::vue::LegacyCaps::for_version(version);
        assert_eq!(parser_caps, lowering_caps);
    }
    let _: vize_ir_l1::framework::vue::LegacyVueVersion = LegacyVueVersion::V2;
    let _: vize_ir_l1::framework::vue::DirectiveArgStyle = DirectiveArgStyle::Colon;
}
