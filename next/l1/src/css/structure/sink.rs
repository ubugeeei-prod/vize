//! Where a reader sends each node: the stored structure, or a streaming
//! consumer of block preludes that keeps no nodes.

pub(super) trait NodeSink {
    /// Whether nodes are stored in the sheet. A streaming sink instead sees
    /// each block prelude's code once and drops consumed comments.
    const STORE_NODES: bool;
    fn block(&mut self, code: &str);
}

impl NodeSink for () {
    const STORE_NODES: bool = true;
    fn block(&mut self, _code: &str) {}
}

pub(super) struct BlockPreludes<F>(pub(super) F);

impl<F: FnMut(&str)> NodeSink for BlockPreludes<F> {
    const STORE_NODES: bool = false;
    fn block(&mut self, code: &str) {
        (self.0)(code);
    }
}
