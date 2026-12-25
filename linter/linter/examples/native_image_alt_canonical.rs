//! Absolute phases over genuine canonical owners, never a legacy/native ratio.
mod image_alt_measurement;

use image_alt_measurement::{Result, ensure, failure};
use vize_ir_l1::{container::vue::DescriptorOptions, markup::SurfaceParseOptions};
use vize_ir_l1_to_l2::native_file::lower_sfc_native;
use vize_ir_l2::lang::js::JsxL2IrProducer;
use vize_linter::native::canonical::NativeCanonicalLint;
use vize_shared_lib::{
    Allocator, SourceRoot,
    config::{VueDialect, VueVersion},
};

fn main() -> Result<()> {
    let a = Allocator::default();
    let messages = image_alt_measurement::messages();
    let body = image_alt_measurement::body();
    let source = vize_shared_lib::cstr!("<template>{body}</template>");
    let owner = lower_sfc_native(
        &a,
        &source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let admitted = owner.admitted().ok_or_else(|| {
        failure(&vize_shared_lib::cstr!(
            "native Vue owner refused: {:?}",
            owner.issues()
        ))
    })?;
    let lint = NativeCanonicalLint::from_vue(admitted);
    let file = owner
        .file()
        .ok_or_else(|| failure("missing genuine Vue File"))?;
    ensure(
        core::ptr::eq(lint.l2ir(), file.l2ir()),
        "same genuine Vue File",
    )?;
    let mut observations = vec![image_alt_measurement::measure(
        "patina.native.canonical.img_alt",
        "Vue NativeSfc canonical File",
        &source,
        || {
            lint.img_alt(&messages).map_err(|error| {
                failure(&vize_shared_lib::cstr!(
                    "native Vue query refused: {error:?}"
                ))
            })
        },
    )?];
    for (kind, representation) in [
        (
            oxc_span::SourceType::jsx(),
            "JSX JsxMarkupL2Ir same-Program canonical File",
        ),
        (
            oxc_span::SourceType::tsx(),
            "TSX JsxMarkupL2Ir same-Program canonical File",
        ),
    ] {
        let source = vize_shared_lib::cstr!("const view = {body};");
        let original =
            oxc_parser::Parser::new(&a, &source, kind.with_module(true)).parse_observed();
        let block = SourceRoot::new(&source)
            .map_err(|error| failure(&vize_shared_lib::cstr!("native source refused: {error:?}")))?
            .whole_block();
        let mut producer = JsxL2IrProducer::new(&a, original, block, 0).map_err(|error| {
            failure(&vize_shared_lib::cstr!(
                "native Program refused: {:?}",
                error.error()
            ))
        })?;
        producer.walk().map_err(|error| {
            failure(&vize_shared_lib::cstr!(
                "native Program walk refused: {error:?}"
            ))
        })?;
        let owner = producer.finish_markup().map_err(|error| {
            failure(&vize_shared_lib::cstr!(
                "canonical File refused: {:?}",
                error.issues()
            ))
        })?;
        let lint = NativeCanonicalLint::from_jsx(&owner).map_err(|error| {
            failure(&vize_shared_lib::cstr!(
                "native JSX context refused: {error:?}"
            ))
        })?;
        ensure(
            core::ptr::eq(lint.l2ir(), owner.l2ir()),
            "same genuine JSX File",
        )?;
        observations.push(image_alt_measurement::measure(
            "patina.native.canonical.img_alt",
            representation,
            &source,
            || {
                lint.img_alt(&messages).map_err(|error| {
                    failure(&vize_shared_lib::cstr!(
                        "native JSX query refused: {error:?}"
                    ))
                })
            },
        )?);
    }
    println!("{}", serde_json::to_string(&observations)?);
    Ok(())
}
