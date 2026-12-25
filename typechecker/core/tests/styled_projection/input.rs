use vize_ir_l1::container::vue::DescriptorOptions;
use vize_shared_lib::config::{VueDialect, VueVersion};

pub(super) fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V3,
        dialect: VueDialect::Vue,
        template: Default::default(),
    }
}
