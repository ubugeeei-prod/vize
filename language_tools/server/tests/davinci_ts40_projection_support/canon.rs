use vize_content_mapper_typechecker::{
    ContentMapperTransformOptions, generate_vue_content_mapper_transform_with_options,
};
use vize_shared_lib::{SmallVec, String, append, cstr};
use vize_typechecker::batch::{
    ImportRewriter, ImportSourceMap, VueDocumentVirtualTsOptions,
    generate_vue_document_virtual_ts_with_options,
};
use vize_typechecker::virtual_ts::VirtualTsOptions;

use super::matrix::Fixture;
use super::normalize::{fixture_path, ordered_lines, sha256};
use super::record::LaneRecord;

pub(super) fn capture_canon(fixture: &Fixture, source: &str, mapper: &LaneRecord) -> LaneRecord {
    let result = generate_vue_document_virtual_ts_with_options(
        fixture_path(fixture),
        source,
        &VirtualTsOptions::default(),
        &ImportRewriter::new(),
        false,
        VueDocumentVirtualTsOptions {
            options_api: fixture.options_api,
            legacy_vue2: fixture.legacy_vue2,
            experimental_patterned_template: false,
            preserve_event_navigation: true,
            configured_global_template_ref: false,
            imports_alias_template_ref: false,
            dialect: Default::default(),
            preserve_missing_vue_diagnostics: true,
        },
    );
    match result {
        Ok(document) => {
            let mappings = ordered_lines(
                document
                    .mapping
                    .spans()
                    .iter()
                    .map(|mapping| {
                        let sub_spans = ordered_lines(
                            mapping
                                .sub_spans
                                .iter()
                                .map(|span| {
                                    cstr!(
                                        "{}:{}>{}:{}",
                                        span.gen_range.start,
                                        span.gen_range.end,
                                        span.src_range.start,
                                        span.src_range.end
                                    )
                                })
                                .collect(),
                        );
                        cstr!(
                            "{}:{}>{}:{}[{sub_spans}]",
                            mapping.gen_range.start,
                            mapping.gen_range.end,
                            mapping.src_range.start,
                            mapping.src_range.end
                        )
                    })
                    .collect(),
            );
            let links = ordered_lines(
                document
                    .mapping
                    .semantic_links()
                    .iter()
                    .map(|link| {
                        cstr!(
                            "{:?}:{}:{}>{}:{}",
                            link.kind,
                            link.source_range.start,
                            link.source_range.end,
                            link.target_range.start,
                            link.target_range.end
                        )
                    })
                    .collect(),
            );
            let import_map = import_source_map_facts(
                &document.import_source_map,
                document.pre_rewrite_code.len(),
                document.code.len(),
            );
            let (diagnostic_count, diagnostics_sha256) = if fixture.legacy_vue2 {
                (0, sha256(""))
            } else {
                (mapper.diagnostic_count, mapper.diagnostics_sha256.clone())
            };
            super::capture::retain(
                fixture,
                "canon",
                &[
                    ("text.ts", &document.code),
                    ("pre-rewrite-text.ts", &document.pre_rewrite_code),
                    ("mappings.txt", &mappings),
                    ("semantic-links.txt", &links),
                    ("import-map.txt", &import_map.raw_map),
                    ("import-probes.txt", &import_map.raw_probes),
                ],
            );
            LaneRecord {
                status: if fixture.legacy_vue2 {
                    "ok:legacy-feature-projection".into()
                } else {
                    "ok".into()
                },
                text_bytes: document.code.len(),
                text_sha256: sha256(&document.code),
                pre_rewrite_text_bytes: document.pre_rewrite_code.len(),
                pre_rewrite_text_sha256: sha256(&document.pre_rewrite_code),
                import_rewrite_count: import_map.rewrite_count,
                import_source_map_sha256: import_map.map_sha256,
                import_source_map_probe_count: import_map.probe_count,
                import_source_map_probes_sha256: import_map.probes_sha256,
                mapping_count: document.mapping.spans().len(),
                mappings_sha256: sha256(&mappings),
                semantic_link_count: document.mapping.semantic_links().len(),
                semantic_links_sha256: sha256(&links),
                diagnostic_count,
                diagnostics_sha256,
                authored_hit_count: 0,
                authored_hits_sha256: sha256(""),
                authored_hit_anchors: SmallVec::new(),
            }
        }
        Err(error) => LaneRecord::error(error),
    }
}

pub(super) fn capture_content_mapper(fixture: &Fixture, source: &str) -> LaneRecord {
    let options = ContentMapperTransformOptions::default().with_options_api(fixture.options_api);
    match generate_vue_content_mapper_transform_with_options(fixture_path(fixture), source, options)
    {
        Ok(transform) => {
            let mappings = ordered_lines(
                transform
                    .mappings
                    .iter()
                    .map(|mapping| cstr!("{:?}", mapping.0))
                    .collect(),
            );
            let links = ordered_lines(
                transform
                    .semantic_links
                    .iter()
                    .map(|link| {
                        cstr!(
                            "{}:{}>{}:{}:{}",
                            link.source_start,
                            link.source_length,
                            link.target_start,
                            link.target_length,
                            link.kind
                        )
                    })
                    .collect(),
            );
            let diagnostics = ordered_lines(
                transform
                    .diagnostics
                    .iter()
                    .map(|diagnostic| {
                        cstr!(
                            "{}:{}:{}:{}",
                            diagnostic.start,
                            diagnostic.length,
                            diagnostic.code,
                            diagnostic.message_text
                        )
                    })
                    .collect(),
            );
            let expected_anchors = fixture.content_mapper_expected_anchors();
            let authored_hits =
                content_mapper_anchor_hits(source, &transform.mappings, &expected_anchors);
            super::capture::retain(
                fixture,
                "content-mapper",
                &[
                    ("text.ts", &transform.text),
                    ("mappings.txt", &mappings),
                    ("semantic-links.txt", &links),
                    ("diagnostics.txt", &diagnostics),
                    ("authored-hits.txt", &authored_hits.details),
                ],
            );
            LaneRecord {
                status: if fixture.legacy_vue2 {
                    "ok:vue3-fixed-production".into()
                } else {
                    "ok".into()
                },
                text_bytes: transform.text.len(),
                text_sha256: sha256(&transform.text),
                pre_rewrite_text_bytes: 0,
                pre_rewrite_text_sha256: sha256(""),
                import_rewrite_count: 0,
                import_source_map_sha256: sha256(""),
                import_source_map_probe_count: 0,
                import_source_map_probes_sha256: sha256(""),
                mapping_count: transform.mappings.len(),
                mappings_sha256: sha256(&mappings),
                semantic_link_count: transform.semantic_links.len(),
                semantic_links_sha256: sha256(&links),
                diagnostic_count: transform.diagnostics.len(),
                diagnostics_sha256: sha256(&diagnostics),
                authored_hit_count: authored_hits.details.lines().count(),
                authored_hits_sha256: sha256(&authored_hits.details),
                authored_hit_anchors: authored_hits.anchors,
            }
        }
        Err(error) => LaneRecord::error(error),
    }
}

fn content_mapper_anchor_hits(
    source: &str,
    mappings: &[vize_content_mapper_typechecker::ContentMapperSpan],
    anchors: &[String],
) -> AuthoredHits {
    let mut hits = SmallVec::<[String; 8]>::new();
    let mut hit_anchors = SmallVec::<[String; 8]>::new();
    for anchor in anchors {
        let previous_hit_count = hits.len();
        for (offset, _) in source.match_indices(anchor.as_str()) {
            for mapping in mappings {
                let [
                    generated,
                    generated_len,
                    original,
                    original_len,
                    kind,
                    features,
                ] = mapping.0;
                let anchor_end = offset + anchor.len();
                let Some(original_end) = original.checked_add(original_len) else {
                    continue;
                };
                if offset >= original && anchor_end <= original_end {
                    hits.push(cstr!(
                        "{anchor}@{offset}|{generated}:{generated_len}>{original}:{original_len}|{kind}:{features}"
                    ));
                }
            }
        }
        if hits.len() > previous_hit_count {
            hit_anchors.push(anchor.clone());
        }
    }
    AuthoredHits {
        details: ordered_lines(hits),
        anchors: hit_anchors,
    }
}

struct AuthoredHits {
    details: String,
    anchors: SmallVec<[String; 8]>,
}

struct ImportSourceMapFacts {
    rewrite_count: usize,
    map_sha256: String,
    probe_count: usize,
    probes_sha256: String,
    raw_map: String,
    raw_probes: String,
}

fn import_source_map_facts(
    map: &ImportSourceMap,
    pre_rewrite_bytes: usize,
    rewritten_bytes: usize,
) -> ImportSourceMapFacts {
    let debug = cstr!("{map:?}");
    // Normal rewrites use literal ranges; the public legacy constructor uses
    // adjustments. Both carriers must keep this fixture non-vacuous.
    let rewrite_count = debug.match_indices("OffsetAdjustment").count()
        + debug.match_indices("ReplacementRange").count();
    let mut probes = String::with_capacity((pre_rewrite_bytes + rewritten_bytes) * 12);
    for original in 0..=pre_rewrite_bytes as u32 {
        append!(probes, "o{original}>{};", map.get_virtual_offset(original));
    }
    for virtual_offset in 0..=rewritten_bytes as u32 {
        append!(
            probes,
            "v{virtual_offset}>{};",
            map.get_original_offset(virtual_offset)
        );
    }
    ImportSourceMapFacts {
        rewrite_count,
        map_sha256: sha256(&debug),
        probe_count: pre_rewrite_bytes + rewritten_bytes + 2,
        probes_sha256: sha256(&probes),
        raw_map: debug,
        raw_probes: probes,
    }
}
