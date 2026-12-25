use super::*;
use crate::container::{ContainerFormat, Vue};
use crate::embed::syntax::EmbedHole;
use crate::framework::vue::version::v1::surface::{self, TextRefusal};
use crate::framework::vue::version::v1::text::TextBoundaryKind;
use crate::markup::SurfaceParseOptions;
use crate::markup::{SurfaceChild, check_fidelity};
use oxc_span::GetSpan;
use vize_shared_lib::config::{VueDialect, VueVersion};
use vize_shared_lib::{Allocator, Span, String};

mod counts;
mod custody;
mod refusals;

fn options() -> DescriptorOptions {
    DescriptorOptions {
        version: VueVersion::V1,
        dialect: VueDialect::Vue,
        template: SurfaceParseOptions::default(),
    }
}
