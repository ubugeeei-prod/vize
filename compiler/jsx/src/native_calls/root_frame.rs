//! Lazy current-data compatibility for actual roots of one original Program.
//! Keys correlate immutable typed nodes only; they grant no source authority.

use std::cell::RefCell;

use oxc_ast::ast::Program;
use vize_ir_l1_to_l2::framework::vue::jsx::{
    JsxRoot, ModuleVisitor, PrologueIssue, RootContext, walk_module,
};
use vize_shared_lib::{FxHashMap, ensure_sufficient_stack};

#[derive(Clone, Copy, PartialEq, Eq, Hash)]
pub(crate) enum RootKey {
    Element(usize),
    Fragment(usize),
}

impl RootKey {
    pub(crate) fn of(root: JsxRoot<'_, '_>) -> Self {
        match root {
            JsxRoot::Element(element) => Self::Element(std::ptr::from_ref(element).addr()),
            JsxRoot::Fragment(fragment) => Self::Fragment(std::ptr::from_ref(fragment).addr()),
        }
    }
}

pub(crate) trait RootCompatibility {
    fn supports(&self, source: &str, root: RootKey) -> bool;
}

/// This stack frame outlives only lowering, not the original parse arena.
/// Ordinary callbacks never request its index and allocate no index storage.
pub(crate) struct RootFrame<'p, 'x, 's> {
    program: &'p Program<'x>,
    source: &'s str,
    index: RefCell<Option<FxHashMap<RootKey, bool>>>,
}

impl<'p, 'x, 's> RootFrame<'p, 'x, 's> {
    pub(crate) fn new(program: &'p Program<'x>, source: &'s str) -> Self {
        Self {
            program,
            source,
            index: RefCell::new(None),
        }
    }
}

impl RootCompatibility for RootFrame<'_, '_, '_> {
    fn supports(&self, source: &str, root: RootKey) -> bool {
        if !std::ptr::eq(self.source, source) {
            return false;
        }
        let mut index = self.index.borrow_mut();
        let roots = index.get_or_insert_with(|| {
            let mut collector = Index {
                roots: FxHashMap::default(),
            };
            // Nested markup belongs to its outer root, so each JSX subtree is
            // profiled once. Later siblings are included before any decision.
            ensure_sufficient_stack(|| walk_module(self.program, &mut collector));
            collector.roots
        });
        roots.get(&root).copied().unwrap_or(false)
    }
}

struct Index {
    roots: FxHashMap<RootKey, bool>,
}

impl<'x> ModuleVisitor<'x> for Index {
    fn prologue_issue(&mut self, _: PrologueIssue<'x>) {
        // The existing owning Finder reports these diagnostics.
    }

    fn root(&mut self, root: JsxRoot<'_, 'x>, _: RootContext<'x>) {
        self.roots.insert(
            RootKey::of(root),
            crate::lower::root_profile_is_supported(root),
        );
    }
}

#[cfg(test)]
mod tests;
