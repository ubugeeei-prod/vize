use vize_ir_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_shared_lib::config::{VueDialect, VueVersion};

pub fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}
