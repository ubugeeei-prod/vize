//! Actual canonical DOM imports retained through source-module assembly.

pub use vize_l4::targets::dom::artifact::{DomRuntimeImport, DomRuntimeSource};

/// The complete actual imports of one canonical DOM emission.
/// Other backend routes retain their existing public preambles.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JsxDomRuntimeImports {
    /// Index in the unchanged public component list.
    pub root_index: usize,
    /// The actual module/global selected by the canonical emitter.
    pub runtime: DomRuntimeSource,
    /// Every used export and its actual emitted local name, in emit order.
    pub imports: Vec<DomRuntimeImport>,
    /// Recorded byte boundary, without parsing generated aliases from text.
    pub preamble_imports_len: usize,
}

#[cfg(test)]
mod tests;

pub(crate) struct RootDomRuntimeImports {
    pub runtime: DomRuntimeSource,
    pub imports: Vec<DomRuntimeImport>,
    pub preamble_imports_len: usize,
}

impl RootDomRuntimeImports {
    pub(crate) fn at(self, root_index: usize) -> JsxDomRuntimeImports {
        JsxDomRuntimeImports {
            root_index,
            runtime: self.runtime,
            imports: self.imports,
            preamble_imports_len: self.preamble_imports_len,
        }
    }
}
