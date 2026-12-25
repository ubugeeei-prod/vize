// A const native Vue 3 pattern table consumed during owner construction.

use super::{Context, NativeHoleKind};
use crate::native::ConstructionFactory;
use vize_ir_l1::framework::vue::directive::DirectiveName;
use vize_shared_lib::Span;

#[derive(Clone, Copy)]
pub(super) struct Directive {
    pub ordinal: usize,
    pub head: DirectiveName,
    pub name_span: Span,
    pub span: Span,
    pub value: Option<Span>,
    pub missing: bool,
}

struct Pattern<'a, R> {
    accepts: fn(&str, DirectiveName) -> bool,
    lower: for<'component> fn(&mut Context<'component, 'a>, &mut R, Directive),
}

impl<'a> Context<'_, 'a> {
    pub(super) fn directive<R: ConstructionFactory<'a>>(
        &mut self,
        region: &mut R,
        directive: Directive,
    ) {
        for pattern in vue3::Patterns::<'a, R>::TABLE {
            if (pattern.accepts)(self.block().root_source(), directive.head) {
                (pattern.lower)(self, region, directive);
                return;
            }
        }
        #[cfg(feature = "component-listener-queries")]
        if self.component.event_references
            && vue3::listener::accepts(self.block().root_source(), directive.head)
        {
            vue3::listener::lower(self, region, directive);
            return;
        }
        self.hole(region, NativeHoleKind::Directive, directive.span);
    }
}
