//! The lowering and the slot and model passes, compiled once per provenance sink.
//!
//! They are generic over the sink, and a generic function is compiled again in
//! every crate that calls it. The methods here name their sink, so this crate
//! holds the only copy, and its users link to it.

use alloc::vec::Vec as StdVec;

use vize_ir_l1::markup::SurfaceChild;
use vize_ir_l2::analysis::model_facts::ModelAnalysis;
use vize_ir_l2::analysis::slot_facts::SlotAnalysis;
use vize_ir_l2::op::{Namespace, Op};
use vize_ir_l2::provenance::{NoProvenance, ProvenanceRecord, ProvenanceSink};
use vize_shared_lib::Vec;
use vize_shared_lib::side_table::SideTable;

use super::{Lowered, cx::Cx, structural::lower_children};
use crate::pass::{vmodel, vslot};

/// A provenance sink that a template can be lowered with.
pub trait LoweringSink: CompiledSink + Default {}

impl<P: CompiledSink + Default> LoweringSink for P {}

/// The functions this crate compiles for a sink.
pub trait CompiledSink: ProvenanceSink + Sized {
    /// Lower the children of the template root.
    fn lower_root<'a>(cx: &mut Cx<'a, Self>, children: &[SurfaceChild<'a>]) -> Vec<'a, Op<'a>>;
    /// The `v-slot` pass, see [`vslot::run`].
    fn slot_facts(lowered: &mut Lowered<'_, Self>) -> SideTable<SlotAnalysis>;
    /// The `v-model` pass, see [`vmodel::run`].
    fn model_facts(lowered: &mut Lowered<'_, Self>) -> SideTable<ModelAnalysis>;
}

macro_rules! compile_for {
    ($($sink:ty),+) => {$(
        impl CompiledSink for $sink {
            fn lower_root<'a>(
                cx: &mut Cx<'a, Self>,
                children: &[SurfaceChild<'a>],
            ) -> Vec<'a, Op<'a>> {
                lower_children(cx, children, Namespace::Html)
            }

            fn slot_facts(lowered: &mut Lowered<'_, Self>) -> SideTable<SlotAnalysis> {
                vslot::facts_of(lowered)
            }

            fn model_facts(lowered: &mut Lowered<'_, Self>) -> SideTable<ModelAnalysis> {
                vmodel::facts_of(lowered)
            }
        }
    )+};
}

compile_for!(StdVec<ProvenanceRecord>, NoProvenance);
