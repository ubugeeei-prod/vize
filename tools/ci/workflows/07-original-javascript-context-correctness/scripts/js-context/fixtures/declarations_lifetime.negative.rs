use oxc_ast::ast::Program;
use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
fn lengthen<'p, 'a>(view: AdmittedScriptDeclarations<'p, 'a>) -> &'a Program<'a> {
    view.program()
}
