//! Stage feed construction for the inspector (Davinci P2-18).
//!
//! The inspector's stage pages, in the feed shape this inspector owns
//! (`folio::feed::StageFeed`, committed schema
//! `docs/next/plan/stage-ladder-feed.schema.json`). There is exactly one
//! serializer of that shape - `StageFeed::to_json` - so this module
//! builds pages and parses the feed's own output into the
//! `serde_json::Value` the payload embeds; it never re-encodes the shape.
//!
//! # What the feed carries today
//!
//! - **L1**: one page per `.vue` file with a template block, produced by
//!   parsing the template into `vize_ir_l1`'s lossless surface tree and
//!   rendering it back (`stage: "s1"`, `pass: "parse"` - a parse product,
//!   not a pass product). By the L1 byte-fidelity law (TS-19) the text
//!   equals the authored template bytes, malformed input included - which
//!   is exactly what the ladder's L1 rung shows, proven through the tree
//!   rather than copied from the source.
//!   The payload stays L1-only: it rides inside share URLs (the P2-18 growth
//!   note). Deeper stage pages come from `compileSfc` `captureStages` and
//!   `vize dump --all-levels`, the product compile that ran.
//! - **Remarks** (P3-13): every inline HTML template's optimization remarks
//!   from the L2 transform pipeline ([`template_remarks`]), spans in the
//!   template's byte frame (the pages' frame).
//!
//! Files that are not `.vue`, fail SFC parsing, or have no template block
//! contribute no page: the feed is a stage-dump channel, not a diagnostics
//! channel (diagnostics stay on their own surfaces).

use vize_shared_lib::pass::RemarkCollector;
use vize_shared_lib::{Allocator, String, cstr};

use vize_compiler_sfc::{SfcParseOptions, parse_sfc};

use super::feed::{StageFeed, StagePage, StageRemark};
use super::payload::InspectorSourceFile;

/// The L1 page for one template: L1 parse + byte-faithful render.
fn l1_page(path: &str, template: &str) -> StagePage {
    let allocator = Allocator::default();
    let (tree, _errors) = vize_ir_l1::markup::parse(&allocator, template);
    let mut text = String::default();
    vize_ir_l1::markup::htmlish::render::render(&tree, &mut |slice| text.push_str(slice));
    StagePage {
        path: Some(String::from(path)),
        stage: cstr!("s1"),
        pass: cstr!("parse"),
        text,
    }
}

/// The optimization remarks (P3-13) the L2 transform pipeline emits for
/// one template: L1 parse, L1→L2 lowering (Vue 3 dialect), the transform
/// pipeline under a remark collector, in canonical order. Spans are byte
/// offsets into `template` - the frame of the feed's L1/L2 pages, so a
/// remark and the page lines it explains highlight the same source bytes.
fn template_remarks(path: &str, template: &str) -> Vec<StageRemark> {
    let allocator = Allocator::default();
    let (tree, errors) = vize_ir_l1::markup::parse(&allocator, template);
    let mut lowered = vize_ir_l1_to_l2::lower_with_caps(
        &allocator,
        &tree,
        &errors,
        vize_ir_l1_to_l2::LegacyCaps::VUE3,
    );
    let mut collector = RemarkCollector::new();
    let _facts = vize_ir_l1_to_l2::pass::run_transform(&mut lowered, &mut collector);
    collector
        .finish()
        .into_iter()
        .map(|remark| StageRemark {
            path: Some(String::from(path)),
            remark,
        })
        .collect()
}

/// A feed's embeddable JSON value, through the one serializer.
fn stage_feed_value_with_remarks(
    command: &str,
    pages: Vec<StagePage>,
    remarks: Vec<StageRemark>,
) -> serde_json::Value {
    let feed = StageFeed {
        command: String::from(command),
        pages,
        remarks,
    };
    // `StageFeed::to_json` emits valid JSON by the feed escaping law;
    // `null` is the unreachable fallback rather than an abort.
    serde_json::from_str(feed.to_json().as_str()).unwrap_or_default()
}

/// The inspector payload's feed: L1 pages for every parseable `.vue` file
/// with a template, in payload file order (see the module docs for why the
/// payload stays L1-only), plus each inline HTML template's optimization
/// remarks (P3-13).
pub(super) fn payload_stage_feed(files: &[InspectorSourceFile]) -> serde_json::Value {
    let mut pages = Vec::new();
    let mut remarks = Vec::new();
    for file in files {
        if !file.path.ends_with(".vue") {
            continue;
        }
        let Ok(descriptor) = parse_sfc(file.source.as_str(), SfcParseOptions::default()) else {
            continue;
        };
        if let Some(template) = descriptor.template.as_ref() {
            pages.push(l1_page(file.path.as_str(), template.content.as_ref()));
            let html = vize_ir_l1::container::lang::is_html_template(template.lang.as_deref());
            if template.src.is_none() && html {
                remarks.extend(template_remarks(
                    file.path.as_str(),
                    template.content.as_ref(),
                ));
            }
        }
    }
    stage_feed_value_with_remarks("inspector", pages, remarks)
}

#[cfg(feature = "inspector-template-products")]
pub(super) mod products;
