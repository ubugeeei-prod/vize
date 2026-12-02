use vize_l1_to_l2::{native_file::NativeSfcObservation, original_script_context::OriginalJavaScriptSetup};
use vize_l1::embed::authored_program::declarations::AdmittedScriptDeclarations;
fn forge<'p, 'a>(owner: &'p NativeSfcObservation<'a>, declarations: AdmittedScriptDeclarations<'p, 'a>)
    -> OriginalJavaScriptSetup<'p, 'a> {
    OriginalJavaScriptSetup { owner, declarations, container_index: 0 }
}
