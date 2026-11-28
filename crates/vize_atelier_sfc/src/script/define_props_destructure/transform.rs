//! Source code transformation for destructured props.
//!
//! Rewrites identifier references to destructured props
//! (e.g., `foo` becomes `__props.foo`) using AST-based analysis.
//!
//! When the source cannot be parsed by OXC, the transform does **not** fall
//! back to a text rewrite (which would silently produce wrong code); instead it
//! surfaces a structured compile diagnostic so the failure is visible.

use oxc_allocator::Allocator;
use oxc_span::SourceType;
use vize_carton::FxHashMap;

use super::PropsDestructuredBindings;
use super::collector::collect_identifier_rewrites;
use crate::script::ScriptCompileContext;
use crate::types::SfcError;
use vize_carton::{String, ToCompactString, profile};

/// Rewrite destructured prop reads in the runtime argument of `defineExpose`.
///
/// Compiler macro statements are removed from the ordinary setup body before
/// that body is transformed, so the expose argument must pass through the
/// same AST rewrite independently before it is emitted as `__expose(...)`.
pub(crate) fn transform_define_expose_destructured_props(
    ctx: &mut ScriptCompileContext,
) -> Result<(), SfcError> {
    let Some(destructured) = ctx.macros.props_destructure.as_ref() else {
        return Ok(());
    };
    let Some(expose) = ctx.macros.define_expose.as_mut() else {
        return Ok(());
    };
    if expose.args.trim().is_empty() {
        return Ok(());
    }

    const PREFIX: &str = "(";
    const SUFFIX: &str = ");";
    let mut wrapped = String::with_capacity(expose.args.len() + PREFIX.len() + SUFFIX.len());
    wrapped.push_str(PREFIX);
    wrapped.push_str(&expose.args);
    wrapped.push_str(SUFFIX);

    let transformed = transform_destructured_props(&wrapped, destructured)?;
    let Some(args) = transformed
        .strip_prefix(PREFIX)
        .and_then(|source| source.strip_suffix(SUFFIX))
    else {
        return Err(SfcError {
            message: String::from("Failed to recover the transformed defineExpose argument."),
            code: Some("DEFINE_EXPOSE_DESTRUCTURE_TRANSFORM".to_compact_string()),
            loc: None,
        });
    };
    expose.args = args.to_compact_string();
    Ok(())
}

/// Transform destructured props references in source code.
///
/// Rewrites `foo` to `__props.foo` for destructured props using AST-based
/// analysis. Returns `Err(SfcError)` (code `DEFINE_PROPS_DESTRUCTURE_PARSE`)
/// when the setup body cannot be parsed, rather than silently text-rewriting
/// identifiers and masking the real parse error.
pub fn transform_destructured_props(
    source: &str,
    destructured: &PropsDestructuredBindings,
) -> Result<String, SfcError> {
    transform_destructured_props_with_edits(source, destructured).map(|(code, _)| code)
}

/// [`transform_destructured_props`] that also reports the rewrites it applied
/// as sorted, disjoint `(start, end, replacement length)` edits of `source`,
/// so a caller can carry source-map provenance through the rewrite (Davinci
/// P3-9). The edits are `None` when rewrites overlap and no such list
/// describes the result.
#[expect(clippy::type_complexity, reason = "single-use tuple")]
pub(crate) fn transform_destructured_props_with_edits(
    source: &str,
    destructured: &PropsDestructuredBindings,
) -> Result<(String, Option<Vec<(usize, usize, usize)>>), SfcError> {
    if destructured.is_empty() {
        return Ok((source.to_compact_string(), Some(Vec::new())));
    }

    // Build map of local name -> prop key
    let mut local_to_key: FxHashMap<&str, &str> = FxHashMap::default();
    for (key, binding) in &destructured.bindings {
        local_to_key.insert(binding.local.as_str(), key.as_str());
    }

    // AST-based transformation.
    let allocator = Allocator::default();
    // Setup sections have already lost their imports; their known module goal
    // still admits await operands that are ambiguous in an ordinary script.
    let source_type = SourceType::from_path("script.ts")
        .unwrap_or_default()
        .with_module(true);
    let ret = profile!(
        "atelier.props_destructure.parse",
        crate::script::parse_script_text(&allocator, source, source_type)
    );

    if ret.fatal_error {
        // Parsing failed: emit a structured diagnostic and skip the transform
        // instead of falling back to a text rewrite that would silently emit
        // wrong code (referencing un-prefixed destructured props at runtime).
        return Err(SfcError {
            message: String::from(
                "Failed to parse <script setup> while rewriting destructured props from \
                 defineProps(). The destructured prop references could not be transformed.",
            ),
            code: Some("DEFINE_PROPS_DESTRUCTURE_PARSE".to_compact_string()),
            loc: None,
        });
    }

    // Collect rewrites: (start, end, replacement)
    let mut rewrites: Vec<(usize, usize, String)> = Vec::new();

    // Walk the AST to find identifier references
    profile!(
        "atelier.props_destructure.collect_rewrites",
        collect_identifier_rewrites(&ret.program, source, &local_to_key, &mut rewrites)
    );

    // Apply rewrites if any found (empty rewrites means all props are shadowed
    // or unused).
    if rewrites.is_empty() {
        return Ok((source.to_compact_string(), Some(Vec::new())));
    }

    // Apply rewrites in reverse order to preserve positions
    rewrites.sort_by_key(|rewrite| std::cmp::Reverse(rewrite.0));

    let mut edits: Vec<(usize, usize, usize)> = rewrites
        .iter()
        .rev()
        .map(|(start, end, replacement)| (*start, *end, replacement.len()))
        .collect();
    let disjoint = edits
        .windows(2)
        .all(|pair| matches!(pair, [left, right] if left.1 <= right.0));
    let mut result = source.to_compact_string();
    for (start, end, replacement) in rewrites {
        result.replace_range(start..end, &replacement);
    }
    if !disjoint {
        edits.clear();
    }
    Ok((result, disjoint.then_some(edits)))
}
