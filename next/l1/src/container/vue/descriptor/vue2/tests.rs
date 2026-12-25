use super::*;
use crate::container::{ContainerFormat, Vue};
use crate::embed::syntax::EmbedHole;
use crate::framework::vue::version::v2::surface::TextRefusal;
use crate::framework::vue::version::v2::text::TextBoundaryKind;
use crate::markup::SurfaceParseOptions;
use crate::markup::{SurfaceChild, check_fidelity};
use vize_shared_lib::config::{VueDialect, VueVersion};
use vize_shared_lib::{Allocator, Span, String};

mod counts;
mod custody;
mod refusals;

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V2,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}
