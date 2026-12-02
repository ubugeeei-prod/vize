use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
fn forge<'p, 'a>(original: &'p vize_l1::embed::syntax::EmbedSyntax<'a>,
    admitted: oxc_parser::AdmittedProgram<'p, 'a>, block: vize_l0::SourceBlock<'a>)
    -> AdmittedScriptDeclarations<'p, 'a> {
    AdmittedScriptDeclarations { original, admitted, block }
}
