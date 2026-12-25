extern crate std;

use super::*;
use crate::native_file::{NativeSelectedSfcIssueKind as Kind, lower_selected_sfc_native};
use vize_ir_l1::{container::vue::ScriptRole, markup::SurfaceParseOptions};
use vize_shared_lib::config::{VueDialect, VueVersion};
mod accepted;
mod refusal;
fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}
#[track_caller]
fn check(condition: bool) -> Result<(), &'static str> {
    if condition {
        Ok(())
    } else {
        Err("required original setup envelope condition")
    }
}
