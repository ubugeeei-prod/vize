use oxc_ast::ast::Program;
use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
pub fn lengthen<'p, 'a>(view: AdmittedScriptDeclarations<'p, 'a>) -> &'p Program<'a> {
    view.program()
}
