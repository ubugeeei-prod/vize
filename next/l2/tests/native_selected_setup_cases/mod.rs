use vize_ir_l1::{
    container::{
        Vue,
        vue::{DescriptorOptions, L1Ir},
    },
    markup::{SelectedTemplateComponent, SurfaceParseOptions},
};
use vize_ir_l2::lang::js::{NativeTemplateL2Ir, NativeTemplateOwner};
use vize_shared_lib::{
    Allocator,
    config::{VueDialect, VueVersion},
};
mod accepted;
mod primitive_strings;
mod refusal;

fn descriptor<'a>(arena: &'a Allocator, source: &'a str) -> L1Ir<'a> {
    Vue.observe_descriptor(
        arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    )
}
fn owner<'a>(
    arena: &'a Allocator,
    source: &'a str,
) -> Result<NativeTemplateOwner<'a>, &'static str> {
    let descriptor = descriptor(arena, source);
    let selected = SelectedTemplateComponent::parse_in(
        arena,
        descriptor.admitted().map_err(|_| "descriptor")?,
    )
    .map_err(|_| "selected parse")?
    .ok_or("selected template")?;
    NativeTemplateOwner::new(selected).map_err(|_| "owner")
}
fn complete<'a>(owner: NativeTemplateOwner<'a>) -> Result<NativeTemplateL2Ir<'a>, &'static str> {
    let mut owner = core::hint::black_box(owner);
    {
        let mut walk = owner.begin().map_err(|_| "native begin")?;
        for child in walk.selected().children() {
            walk.child(child).map_err(|_| "original child")?;
        }
        walk.complete().map_err(|_| "normal original end")?;
    }
    Ok(core::hint::black_box(owner.finish()))
}
#[track_caller]
fn check(condition: bool) -> Result<(), &'static str> {
    if condition {
        Ok(())
    } else {
        Err("required selected setup condition")
    }
}
