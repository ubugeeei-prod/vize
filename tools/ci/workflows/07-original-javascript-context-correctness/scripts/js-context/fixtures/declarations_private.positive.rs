use vize_l1::embed::{syntax::EmbedSyntax, authored_program::declarations::{AdmittedScriptDeclarations, AdmittedDeclarationError}};
use vize_l0::SourceBlock;
pub fn construct<'p, 'a>(original: &'p EmbedSyntax<'a>, block: SourceBlock<'a>) -> Result<AdmittedScriptDeclarations<'p, 'a>, AdmittedDeclarationError> {
    AdmittedScriptDeclarations::new(original, block)
}
