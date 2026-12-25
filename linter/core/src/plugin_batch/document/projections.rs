//! Additional API v2 records. Keep template IDs intact for the L2 side tables.
use super::{PluginDocument, Span, Walk};
use oxc_allocator::Allocator;
use oxc_ast::ast::{Argument, CallExpression};
use oxc_ast_visit::{Visit, walk};
use oxc_span::GetSpan;
use vize_semantic::sfc::SfcDescriptor;

use vize_linter_rule::script_parses::lint_scripts;

#[derive(Clone, Copy, Default)]
pub(crate) struct Projections {
    calls: bool,
    blocks: bool,
}

impl Projections {
    pub(crate) fn select(&mut self, kind: &str) {
        match kind {
            "script.call" => self.calls = true,
            "sfc.custom-block" => self.blocks = true,
            _ => {}
        }
    }

    pub(super) fn any(self) -> bool {
        self.calls || self.blocks
    }

    pub(super) fn append(self, document: &mut PluginDocument, descriptor: &SfcDescriptor<'_>) {
        if !self.any() {
            return;
        }
        let mut walk = Walk {
            nodes: core::mem::take(&mut document.nodes),
        };
        if self.calls {
            let arena = Allocator::default();
            let scripts = lint_scripts(&arena, descriptor);
            let mut blocks = [
                descriptor.script.as_ref().map(|block| (block, false)),
                descriptor.script_setup.as_ref().map(|block| (block, true)),
            ];
            blocks.sort_by_key(|entry| entry.map(|(block, _)| block.loc.start));
            for (block, setup) in blocks.into_iter().flatten() {
                if block.src.is_some()
                    || !matches!(
                        block.lang.as_deref().map(str::trim),
                        None | Some(
                            "js" | "javascript"
                                | "mjs"
                                | "ts"
                                | "typescript"
                                | "mts"
                                | "jsx"
                                | "tsx"
                        )
                    )
                {
                    continue;
                }
                let parsed = if setup {
                    scripts.script_setup()
                } else {
                    scripts.script()
                };
                if let Some(parsed) = parsed.filter(|parsed| !parsed.panicked) {
                    Calls {
                        walk: &mut walk,
                        content: block.content.as_ref(),
                        offset: block.loc.start as u32,
                        parent: None,
                    }
                    .visit_program(&parsed.program);
                }
            }
        }
        if self.blocks {
            for block in &descriptor.custom_blocks {
                let loc = &block.loc;
                let Some(content) = document.source.get(loc.start..loc.end) else {
                    continue;
                };
                let span = Span::new(loc.tag_start as u32, loc.tag_end as u32);
                walk.push(None, "sfc.custom-block", span, |node| {
                    node.name = Some(block.block_type.as_ref().to_owned());
                    node.value = Some(content.to_owned());
                    node.value_span = Some(Span::new(loc.start as u32, loc.end as u32));
                    node.attrs = block
                        .attrs
                        .iter()
                        .map(|(key, value)| {
                            (key.as_ref().to_owned(), Some(value.as_ref().to_owned()))
                        })
                        .collect();
                    node.attrs.sort_unstable();
                });
            }
        }
        document.nodes = walk.nodes;
    }
}

struct Calls<'a> {
    walk: &'a mut Walk,
    content: &'a str,
    offset: u32,
    parent: Option<u32>,
}

impl<'a> Visit<'a> for Calls<'_> {
    fn visit_call_expression(&mut self, call: &CallExpression<'a>) {
        let span = Span::new(self.offset + call.span.start, self.offset + call.span.end);
        let id = self.walk.push(self.parent, "script.call", span, |node| {
            node.name = Some(call.callee.span().source_text(self.content).to_owned());
            node.value = Some(call.span.source_text(self.content).to_owned());
            node.value_span = Some(span);
            if let Some(Argument::StringLiteral(literal)) = call.arguments.first() {
                node.first_string_argument = Some(literal.value.as_str().into());
            }
        });
        let parent = self.parent.replace(id as u32);
        walk::walk_call_expression(self, call);
        self.parent = parent;
    }
}
