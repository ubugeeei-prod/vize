//! Encode changed module identities at the existing AST literal boundary.

use vize_carton::String;

use super::{ImportSourceMap, ReplacedLiterals, RewriteResult};

/// Apply `rewrites` of `source`, which the rewriter found for any specifier rule.
pub(super) fn apply(
    source: &str,
    mut rewrites: Vec<(u32, u32, String)>,
    mut replaced: Option<&mut ReplacedLiterals>,
) -> RewriteResult {
    rewrites.sort_by_key(|rewrite| std::cmp::Reverse(rewrite.0));

    // Reserve every replacement up front: growing per literal leaves the
    // retained projection with up to twice its length in capacity.
    let mut output = String::with_capacity(
        rewrites
            .iter()
            .map(|(_, _, path)| path.len())
            .sum::<usize>()
            .saturating_add(source.len()),
    );
    output.push_str(source);
    let mut source_map = ImportSourceMap::for_rewrites(rewrites.len());

    for (start, end, new_path) in rewrites {
        if let Some(length) = replace(&mut output, source, start, end, &new_path) {
            // `replace` admitted the literal only with a quote on each side.
            let literal = source
                .get((start as usize).saturating_sub(1)..=end as usize)
                .unwrap_or_default();
            source_map.record_replacement(start, end, length, literal);
            if let Some(replaced) = replaced.as_deref_mut() {
                replaced.push(start, new_path);
            }
        }
    }
    source_map.finish_descending_replacements();
    if let Some(replaced) = replaced {
        replaced.finish();
    }

    RewriteResult {
        code: output,
        source_map,
    }
}

/// Returns the emitted content length for the import map's atomic interval.
/// The AST spans exclude delimiters. A safe path keeps the original quote and
/// needs no temporary output buffer; only unsafe content uses the shared encoder.
pub(super) fn replace(
    output: &mut String,
    source: &str,
    start: u32,
    end: u32,
    path: &str,
) -> Option<u32> {
    let start = start as usize;
    let end = end as usize;
    let quote_start = start.checked_sub(1)?;
    let quote = *source.as_bytes().get(quote_start)?;
    if !matches!(quote, b'\'' | b'"')
        || source.as_bytes().get(end) != Some(&quote)
        || source.get(start..end).is_none()
    {
        return None;
    }
    if !path
        .bytes()
        .any(|byte| byte == quote || byte == b'\\' || byte < 0x20)
        && !path.contains(['\u{2028}', '\u{2029}'])
    {
        output.replace_range(start..end, path);
        return Some(path.len() as u32);
    }
    let mut encoded = crate::virtual_ts::TextBuf::with_capacity(path.len() + 2);
    crate::virtual_ts::push_ts_string_literal(&mut encoded, path);
    let content_length = encoded.len() - 2;
    output.replace_range(quote_start..end + 1, &encoded);
    Some(content_length as u32)
}

#[cfg(test)]
mod tests;
