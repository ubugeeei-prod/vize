use vize_l1_to_l2::{native_file::NativeSfcObservation, original_script_context::OriginalJavaScriptSetup};
fn escape<'a>(owner: NativeSfcObservation<'a>) -> OriginalJavaScriptSetup<'a, 'a> {
    OriginalJavaScriptSetup::from_observation(&owner).unwrap()
}
