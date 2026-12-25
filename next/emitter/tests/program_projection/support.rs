use vize_ir_l1::embed::syntax::{EmbedSyntax, ProgramOptions, parse_program_once};
use vize_ir_l1::embed::{EmbedSource, Lang};
use vize_ir_l2::file::L2Ir;
use vize_ir_l2::lang::js::{L2IrProducer, ProgramInput, ProgramScope};
use vize_shared_lib::{Allocator, SourceBlock, Span};

pub fn syntax<'a>(
    arena: &'a Allocator,
    block: SourceBlock<'a>,
    lang: Lang,
) -> Option<EmbedSyntax<'a>> {
    Some(parse_program_once(
        arena,
        EmbedSource::authored(block.root_source(), block.span()).ok()?,
        ProgramOptions::module(lang),
    ))
}

pub fn file<'a>(arena: &'a Allocator, source: &'a str, lang: Lang) -> Option<L2Ir<'a>> {
    let block = vize_shared_lib::SourceRoot::new(source).ok()?.whole_block();
    let syntax = syntax(arena, block, lang)?;
    let mut producer = L2IrProducer::new(arena, source).ok()?;
    producer
        .program(
            ProgramInput::checked(syntax.admitted_program()?, block, 17).ok()?,
            ProgramScope::Module,
        )
        .ok()?;
    producer.finish().ok()
}

pub fn whole(source: &str) -> Option<Span> {
    Some(Span::new(0, u32::try_from(source.len()).ok()?))
}
