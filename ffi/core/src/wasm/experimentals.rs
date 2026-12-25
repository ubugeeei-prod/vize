use crate::CompilerOptions;
use vize_atelier_core::options::ParserOptions;
use vize_compiler_vdom::DomCompilerOptions;

pub(super) fn experimental_flags(opts: &CompilerOptions) -> (bool, bool, bool) {
    (
        opts.experimental_in_tag_comments.unwrap_or(false),
        opts.experimental_patterned_template.unwrap_or(false),
        opts.experimental_self_component.unwrap_or(false),
    )
}

pub(super) fn compiler_parser_options(
    opts: &CompilerOptions,
    whitespace: vize_atelier_core::WhitespaceStrategy,
) -> ParserOptions {
    ParserOptions {
        whitespace,
        is_pre_tag: |tag| tag == "pre",
        custom_renderer: opts.custom_renderer.unwrap_or(false),
        experimental_in_tag_comments: opts.experimental_in_tag_comments.unwrap_or(false),
        ..Default::default()
    }
}

pub(super) fn experimental_dom_options(opts: &CompilerOptions) -> DomCompilerOptions {
    let (
        experimental_in_tag_comments,
        experimental_patterned_template,
        _experimental_self_component,
    ) = experimental_flags(opts);
    DomCompilerOptions {
        experimental_in_tag_comments,
        experimental_patterned_template,
        ..Default::default()
    }
}
