use std::path::{Path, PathBuf};
use vize_atelier_core::TemplateSyntaxMode;
use vize_shared_lib::hash::hash_str;

#[derive(Default)]
pub(super) struct BatchStats {
    pub(super) success: usize,
    pub(super) failed: usize,
    pub(super) input_bytes: usize,
    pub(super) output_bytes: usize,
}

impl BatchStats {
    pub(super) fn failed() -> Self {
        Self {
            failed: 1,
            ..Default::default()
        }
    }

    pub(super) fn add(mut self, other: Self) -> Self {
        self.success += other.success;
        self.failed += other.failed;
        self.input_bytes += other.input_bytes;
        self.output_bytes += other.output_bytes;
        self
    }
}

#[derive(Clone, Copy, Debug, Eq, Hash, PartialEq)]
pub(super) struct BatchCompileCandidateKey {
    source_hash: u64,
    source_len: usize,
    parent_hash: u64,
    parent_len: usize,
    component_name_len: usize,
    options: u16,
}

pub(super) struct BatchCompileJob {
    pub(super) path: PathBuf,
    pub(super) source: String,
    pub(super) repeats: usize,
    pub(super) input_bytes: usize,
    pub(super) remaining: Vec<usize>,
}

impl BatchCompileJob {
    pub(super) fn single(path: PathBuf, source: String) -> Self {
        let input_bytes = source.len();
        Self {
            path,
            source,
            repeats: 1,
            input_bytes,
            remaining: Vec::new(),
        }
    }
}

pub(super) fn batch_options_bits(
    ssr: bool,
    vapor: bool,
    is_ts: bool,
    template_syntax: TemplateSyntaxMode,
    whitespace: crate::whitespace::ResolvedWhitespace,
    standalone: bool,
    inline_render: bool,
    is_prod: bool,
    experimental_bits: u16,
) -> u16 {
    u16::from(ssr)
        | (u16::from(vapor) << 1)
        | (u16::from(is_ts) << 2)
        | (u16::from(template_syntax_bits(template_syntax)) << 3)
        | (u16::from(standalone) << 5)
        | (u16::from(inline_render && !standalone) << 12)
        | (u16::from(is_prod) << 13)
        | (u16::from(whitespace.strategy == vize_atelier_core::WhitespaceStrategy::Preserve) << 10)
        | (u16::from(whitespace.legacy_line_breaks) << 11)
        | (u16::from(whitespace.vue2_preserve) << 14)
        | experimental_bits
}

/// How a native compile request chooses the production module shape.
///
/// `mode: "function"` inlines the render and rewrites the module into a
/// standalone function. `inlineTemplate` inlines the render into `setup()` and
/// keeps the ES module. `isProd` drops dev-only prop runtime metadata.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct SfcOutputShape {
    pub(super) inline_render: bool,
    pub(super) standalone: bool,
    pub(super) is_prod: bool,
}

pub(super) fn sfc_output_shape(
    mode: Option<&str>,
    inline_template: Option<bool>,
    is_prod: Option<bool>,
) -> SfcOutputShape {
    let standalone = mode == Some("function");
    SfcOutputShape {
        inline_render: standalone || inline_template.unwrap_or(false),
        standalone,
        is_prod: is_prod.unwrap_or(false),
    }
}

fn template_syntax_bits(template_syntax: TemplateSyntaxMode) -> u8 {
    match template_syntax {
        TemplateSyntaxMode::Standard => 0,
        TemplateSyntaxMode::Strict => 1,
        TemplateSyntaxMode::Quirks => 2,
        _ => 3,
    }
}

pub(super) fn should_cache_batch_compile(source: &str, component_name: &str) -> bool {
    if component_name.is_empty() {
        return true;
    }

    !source.contains(component_name)
        && !source.contains(component_name_to_kebab_case(component_name).as_str())
}

fn component_name_to_kebab_case(component_name: &str) -> String {
    let mut out = String::with_capacity(component_name.len());
    for (index, ch) in component_name.chars().enumerate() {
        if ch.is_ascii_uppercase() {
            if index != 0 {
                out.push('-');
            }
            out.push(ch.to_ascii_lowercase());
        } else {
            out.push(ch);
        }
    }
    out
}

pub(super) fn batch_compile_candidate_key(
    path: &Path,
    source: &str,
    component_name: &str,
    option_bits: u16,
) -> BatchCompileCandidateKey {
    let (parent_hash, parent_len) = parent_cache_parts(path);
    BatchCompileCandidateKey {
        source_hash: hash_str(source),
        source_len: source.len(),
        parent_hash,
        parent_len,
        component_name_len: component_name.len(),
        options: option_bits,
    }
}

fn parent_cache_parts(path: &Path) -> (u64, usize) {
    let Some(parent) = path.parent() else {
        return (hash_str(""), 0);
    };
    let parent = parent.to_string_lossy();
    (hash_str(parent.as_ref()), parent.len())
}

#[cfg(test)]
mod tests {
    use super::sfc_output_shape;

    #[test]
    fn production_inline_keeps_the_module_and_marks_prod() {
        let shape = sfc_output_shape(None, Some(true), Some(true));
        assert!(shape.inline_render);
        assert!(!shape.standalone);
        assert!(shape.is_prod);
    }

    #[test]
    fn function_mode_stays_a_standalone_rewrite() {
        let shape = sfc_output_shape(Some("function"), None, None);
        assert!(shape.inline_render);
        assert!(shape.standalone);
        assert!(!shape.is_prod);
    }

    #[test]
    fn omitted_flags_keep_the_dev_module() {
        let shape = sfc_output_shape(None, None, None);
        assert!(!shape.inline_render);
        assert!(!shape.standalone);
        assert!(!shape.is_prod);
    }
}
