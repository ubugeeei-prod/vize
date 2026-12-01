//! The previous sequential rewrite is the byte-and-coordinate oracle.

use super::super::reference_publicize_generated_diagnostic_helpers;
use super::{
    CompactString, DiagnosticOwnership, GenericCopies, GenericParameters, State, VizeMapping,
    VizeSemanticLink, VizeSemanticLinkKind, VizeSubSpan, publicize_generated_diagnostic_helpers,
    state,
};

fn run(reference: bool, seed: usize, wide: bool) -> State {
    let raw = "T extends Missing";
    let mut code =
        CompactString::from("/// <reference types=\"$PublicComponentAttrs 日本 🧭\" />\r\n");
    code.push_str(&vize_l0::cstr!(
        "function __setup<{raw}>() {{}}\r\ntype Echo<{raw}> = T;\r\n"
    ));
    let mut parameters = GenericParameters::parse(raw);
    parameters.origin = Some(100_000);
    let attribute = code.find(raw).expect("attribute");
    let mut mappings: Vec<_> = parameters.authored_rows(attribute).collect();
    let mut links = Vec::new();
    let mut ownership = DiagnosticOwnership::default();
    for index in 0..32 {
        if wide {
            code.push_str(&"/* 日本 🧭 */\n".repeat(2048));
        }
        let start = code.len();
        code.push_str("type $ComponentCheckProps<T> = $PublicComponentAttrs<T>;\r\n");
        let end = code.len();
        // Authored whole names, partial overlaps and zero-length points all
        // participate in the old protection rule. Subspans move independently.
        let protected = match (seed + index) % 5 {
            0 => Some(start + 5..start + 25),
            1 => Some(start + 6..start + 7),
            2 => Some(end - 20..end - 20),
            _ => None,
        };
        if let Some(generated) = protected {
            mappings.push(VizeMapping {
                gen_range: generated,
                src_range: 500..501,
                sub_spans: vec![VizeSubSpan {
                    gen_range: end - 2..end,
                    src_range: 600..602,
                }],
            });
        }
        links.push(VizeSemanticLink {
            source_range: start + index % 27..end - index % 23,
            target_range: end..end,
            kind: VizeSemanticLinkKind::VueTemplatePropBinding,
        });
        // Include proof rows ending on, inside and beyond either replacement.
        let first_end = start + 5 + "$ComponentCheckProps".len();
        let owned = start + index % 23..first_end + (seed + index) % 24;
        ownership.record_diagnostic_primary(owned.clone(), 30..35);
        ownership.protect_callback_primary(owned);
    }
    let mut copies = GenericCopies::find(&code, &mappings, &parameters).expect("generic echoes");
    let mut prop_links = links.clone();
    prop_links.reverse();
    let ownership = ownership.into();
    let rewrite = if reference {
        reference_publicize_generated_diagnostic_helpers
    } else {
        publicize_generated_diagnostic_helpers
    };
    rewrite(
        &mut code,
        &mut mappings,
        &mut links,
        &mut prop_links,
        Some(&mut copies),
        Some(&ownership),
    );
    state(
        &code,
        &mappings,
        &links,
        &prop_links,
        Some(&copies),
        &ownership,
    )
}

#[test]
fn batched_public_names_match_sequential_bytes_and_all_coordinate_families() {
    for seed in 0..64 {
        assert_eq!(
            run(false, seed, false),
            run(true, seed, false),
            "seed {seed}"
        );
    }
}

#[test]
fn bounded_batches_match_all_sequential_coordinates_across_wide_unicode_gaps() {
    for seed in [0, 3] {
        assert_eq!(run(false, seed, true), run(true, seed, true), "seed {seed}");
    }
}
