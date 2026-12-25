//! Protocol DTOs for the TypeScript content mapper.

use serde::Serialize;
use vize_shared_lib::String as CompactString;

/// The virtual extension a generated Vue module is parsed as.
///
/// TypeScript resolves the virtual syntax per transform response rather than
/// from the package manifest, so this travels on the wire. A generated module
/// is always `.tsx` because it can contain a JSX render expression even when
/// the authored `<script>` block has no JSX of its own. A script that does not
/// parse is published in its own dialect instead.
pub const CONTENT_MAPPER_VIRTUAL_EXTENSION: &str = ".tsx";
pub const CONTENT_MAPPER_SFC_PARSE_ERROR_CODE: i32 = 100_001;
pub const CONTENT_MAPPER_GENERATED_DIAGNOSTIC_CODE: i32 = 100_002;

/// A TypeScript content-mapper transform result.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentMapperTransform {
    pub text: CompactString,
    /// The virtual extension TypeScript parses `text` as.
    pub extension: &'static str,
    pub mappings: Vec<ContentMapperSpan>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub semantic_links: Vec<ContentMapperSemanticLink>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub diagnostic_directives: Option<ContentMapperDiagnosticDirectives>,
    pub diagnostics: Vec<ContentMapperDiagnostic>,
}

/// A protocol v1 span tuple:
/// `[generatedStart, generatedLength, originalStart, originalLength, kind, featureMask]`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct ContentMapperSpan(pub [usize; 6]);

/// Stable semantic links between generated ranges.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentMapperSemanticLink {
    pub source_start: usize,
    pub source_length: usize,
    pub target_start: usize,
    pub target_length: usize,
    pub kind: &'static str,
}

/// A diagnostic expressed in the mapper's negotiated UTF-8 coordinates.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentMapperDiagnostic {
    pub message_text: CompactString,
    pub start: usize,
    pub length: usize,
    pub code: i32,
}

/// Framework directives that suppress TypeScript diagnostics in virtual
/// ranges, shared across the compact directive tuples.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentMapperDiagnosticDirectives {
    pub unused_expect_directive_diagnostics: Vec<ContentMapperUnusedExpectDiagnostic>,
    pub directives: Vec<ContentMapperDiagnosticDirective>,
}

/// The error TypeScript reports when an expect directive suppressed nothing.
#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentMapperUnusedExpectDiagnostic {
    pub code: i32,
    pub message_text: CompactString,
}

/// Policy stored in a mapped diagnostic directive tuple.
pub const DIRECTIVE_POLICY_IGNORE: usize = 0;
/// Policy for directives that must suppress at least one diagnostic.
pub const DIRECTIVE_POLICY_EXPECT: usize = 1;

/// No diagnostic-code selector is attached to an ignore directive.
pub const DIRECTIVE_DIAGNOSTIC_CODE_NONE: usize = 0;

/// A mapped diagnostic directive tuple:
/// `[originalStart, originalLength, virtualStart, virtualEnd, policy,
/// policyValue]`.
///
/// `policyValue` is the unused-expect diagnostic index for expect directives.
/// For ignore directives it is an optional TypeScript diagnostic-code selector,
/// where zero means no selector. The wire encoder only sends an ignore selector
/// to hosts that advertised support during `initialize`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct ContentMapperDiagnosticDirective(pub [usize; 6]);

impl ContentMapperDiagnosticDirective {
    /// Builds an ignore directive that can suppress only `diagnostic_code`.
    ///
    /// A selected directive must never be encoded as a range-only ignore when
    /// the host did not advertise selector support.
    pub const fn ignore_with_diagnostic_code(
        original_start: usize,
        original_length: usize,
        virtual_start: usize,
        virtual_end: usize,
        diagnostic_code: usize,
    ) -> Self {
        assert!(diagnostic_code != DIRECTIVE_DIAGNOSTIC_CODE_NONE);
        assert!(diagnostic_code <= i32::MAX as usize);
        Self([
            original_start,
            original_length,
            virtual_start,
            virtual_end,
            DIRECTIVE_POLICY_IGNORE,
            diagnostic_code,
        ])
    }

    /// The selected TypeScript diagnostic code for an ignore directive.
    pub const fn diagnostic_code(&self) -> Option<usize> {
        let tuple = &self.0;
        if tuple[4] == DIRECTIVE_POLICY_IGNORE && tuple[5] != DIRECTIVE_DIAGNOSTIC_CODE_NONE {
            Some(tuple[5])
        } else {
            None
        }
    }
}

pub(super) fn protocol_semantic_links(
    links: &[crate::virtual_ts::VizeSemanticLink],
) -> Vec<ContentMapperSemanticLink> {
    links
        .iter()
        .filter_map(|link| match link.kind {
            crate::virtual_ts::VizeSemanticLinkKind::VueSetupTemplateRefUnwrap => {
                Some(ContentMapperSemanticLink {
                    source_start: link.source_range.start,
                    source_length: link.source_range.len(),
                    target_start: link.target_range.start,
                    target_length: link.target_range.len(),
                    kind: "vueSetupTemplateRefUnwrap",
                })
            }
            // This edge drives Vize's canonical workspace queries. Protocol v1
            // has no corresponding kind, so it must not reach upstream.
            crate::virtual_ts::VizeSemanticLinkKind::VueComponentPropNavigation
            | crate::virtual_ts::VizeSemanticLinkKind::VueComponentPropCompletion
            | crate::virtual_ts::VizeSemanticLinkKind::VueTemplatePropBinding
            | crate::virtual_ts::VizeSemanticLinkKind::VuePlainScriptExport
            | crate::virtual_ts::VizeSemanticLinkKind::VueOptionsApiBinding
            | crate::virtual_ts::VizeSemanticLinkKind::VueSetupImportSpecialization => None,
        })
        .collect()
}
