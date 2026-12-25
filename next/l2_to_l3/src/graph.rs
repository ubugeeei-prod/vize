use crate::{Lowered, lower};
use vize_shared_lib::Allocator;

impl<'a> Lowered<'a> {
    #[must_use]
    pub fn l3ir(&self) -> &vize_ir_l3::L3Ir<'a> {
        &self.l3ir
    }
}

/// Lower the root from a complete native L2 file.
#[must_use]
pub fn lower_ir<'a>(allocator: &'a Allocator, l2ir: &vize_ir_l2::L2Ir<'_>) -> Lowered<'a> {
    lower(allocator, l2ir.root_region())
}
