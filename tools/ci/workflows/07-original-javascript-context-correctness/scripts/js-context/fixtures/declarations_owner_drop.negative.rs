use vize_l0::SourceBlock;
use vize_l1::embed::{syntax::EmbedSyntax, authored_program::declarations::AdmittedScriptDeclarations};
fn discard<'a>(owner: EmbedSyntax<'a>, block: SourceBlock<'a>) {
    let view = AdmittedScriptDeclarations::new(&owner, block).unwrap();
    drop(owner);
    let _ = view.program();
}
