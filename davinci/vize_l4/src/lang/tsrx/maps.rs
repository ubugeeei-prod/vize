//! Original-source map assembly; the original module is never reparsed here.
use super::{CompileOptions, Compiled, Failure, dom};
use vize_l0::Allocator;
use vize_l1::markup::tsrx::TsrxModule;
use vize_l2::lang::tsrx::TsrxL2Templates;

pub(super) fn module<'a>(
    allocator: &'a Allocator,
    module: &'a TsrxModule<'a>,
    artifacts: TsrxL2Templates<'a>,
    options: &CompileOptions<'_>,
) -> Result<Compiled, Failure> {
    let source = module.program().source_text;
    let document = dom::module_recorded(allocator, module, artifacts)?;
    #[cfg(feature = "typescript")]
    let document = if options.erase_types {
        super::erase::erase_recorded(&document, source).map_err(|message| Failure {
            diagnostics: alloc::vec![super::Diagnostic {
                code: super::Code::Emit(super::EmitIssue::TypeErasure),
                message,
                start: 0,
                end: source.len() as u32
            }],
        })?
    } else {
        document
    };
    let map = document.source_map_with_copies(options.filename, source);
    Ok(Compiled {
        code: document.into_string(),
        map: Some(map),
    })
}
