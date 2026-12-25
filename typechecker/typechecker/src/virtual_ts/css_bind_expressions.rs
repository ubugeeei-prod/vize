//! CSS `v-bind()` arguments of the file being projected.
//!
//! The batch projection binds the arguments of a file's original `<style>`
//! blocks for the duration of one generation, the way it binds generated
//! names, so the template scope can check them without threading another
//! option through the generator.

use std::cell::RefCell;

use vize_carton::String;

/// One CSS `v-bind()` argument: its authored text and its file offset.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct CssBindExpression {
    pub(crate) expression: String,
    pub(crate) start: u32,
}

thread_local! {
    /// Projections are synchronous per thread, like the generated names.
    static CURRENT: RefCell<Vec<CssBindExpression>> = const { RefCell::new(Vec::new()) };
}

/// Restores an outer projection's arguments on return and unwinding.
pub(crate) struct Binding(Option<Vec<CssBindExpression>>);

impl Drop for Binding {
    fn drop(&mut self) {
        if let Some(outer) = self.0.take() {
            CURRENT.with_borrow_mut(|current| *current = outer);
        }
    }
}

/// Bind every `v-bind()` argument of the original style blocks, in source
/// order. A block whose content is not its own byte range of `source`
/// contributes nothing, since its arguments could not be mapped back.
pub(crate) fn bind(source: &str, styles: &[vize_semantic::sfc::SfcStyleBlock<'_>]) -> Binding {
    let mut expressions = Vec::new();
    for style in styles {
        let Some(content) = source.get(style.loc.start..style.loc.end) else {
            continue;
        };
        if content != style.content {
            continue;
        }
        for call in vize_ir_l1::css::bind::v_bind_calls(content) {
            let Some(expression) = content.get(call.expression_range()) else {
                continue;
            };
            let Ok(start) = u32::try_from(style.loc.start + call.expression_start) else {
                continue;
            };
            expressions.push(CssBindExpression {
                expression: String::from(expression),
                start,
            });
        }
    }
    Binding(Some(CURRENT.with_borrow_mut(|current| {
        core::mem::replace(current, expressions)
    })))
}

/// Read the arguments bound for the current projection (none outside one).
pub(crate) fn with_current<R>(read: impl FnOnce(&[CssBindExpression]) -> R) -> R {
    CURRENT.with_borrow(|current| read(current))
}

#[cfg(test)]
mod tests {
    use super::{bind, with_current};

    #[test]
    fn binds_original_style_arguments_and_restores_the_outer_projection() {
        let source = "<template><i/></template>\n<style>\ni { color: v-bind(color); width: v-bind('size + \"px\"'); }\n/* v-bind(skipped) */\n</style>\n";
        let descriptor = vize_compiler_sfc::parse_sfc(source, Default::default()).expect("parse");
        {
            let _binding = bind(source, &descriptor.styles);
            with_current(|current| {
                let read: Vec<_> = current
                    .iter()
                    .map(|css| (css.expression.as_str(), css.start))
                    .collect();
                assert_eq!(read, [("color", 52), ("size + \"px\"", 75)]);
                for (expression, start) in read {
                    assert_eq!(
                        source.get(start as usize..start as usize + expression.len()),
                        Some(expression)
                    );
                }
            });
        }
        with_current(|current| assert!(current.is_empty()));
    }
}
