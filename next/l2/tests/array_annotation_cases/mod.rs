use oxc_parser::{Parser, ProgramObservation};
use oxc_span::SourceType;
use vize_ir_l2::file::{InitializerKind, L2Ir, L2IrIssueKind, Namespace, ScriptUnit};
use vize_ir_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};
use vize_ir_l2::query::PositionQueryError;
use vize_shared_lib::{Allocator, SourceBlock, SourceRoot, String, cstr};

fn lower<'a>(
    arena: &'a Allocator,
    source: &'a str,
    block: SourceBlock<'a>,
    observed: &ProgramObservation<'a>,
) -> L2Ir<'a> {
    let mut producer = L2IrProducer::new(arena, source).unwrap();
    producer
        .program(
            ProgramInput::checked(observed.admitted().unwrap(), block, 7).unwrap(),
            ProgramScope::Module,
        )
        .unwrap();
    producer.finish().unwrap()
}

mod custody;
mod forms;
mod navigation;
