use super::super::super::{AttributeView, SelectedTemplateComponent, TemplateGrammar};
use super::{AttributeForHead, AttributeOperandError};
use crate::container::Vue;
use crate::container::vue::DescriptorOptions;
use crate::embed::Lang;
use crate::embed::syntax::{EmbedHole, ForHeadHole, ForInput, ForRefusal};
use vize_shared_lib::{
    Allocator,
    config::{VueDialect, VueVersion},
};

fn selected<'a>(
    arena: &'a Allocator,
    source: &'a str,
) -> Result<SelectedTemplateComponent<'a>, &'static str> {
    let descriptor = Vue.observe_descriptor(
        arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: crate::markup::SurfaceParseOptions::default(),
        },
    );
    let admitted = descriptor
        .admitted()
        .map_err(|_| "fixture descriptor refused")?;
    SelectedTemplateComponent::parse_in(arena, admitted)
        .map_err(|_| "fixture component parse failed")?
        .ok_or("fixture has no selected template")
}

fn first_attribute<'s, 'a>(owner: &'s SelectedTemplateComponent<'a>) -> AttributeView<'s, 'a> {
    owner
        .children()
        .next()
        .unwrap()
        .into_element()
        .unwrap()
        .attributes()
        .next()
        .unwrap()
}

mod ownership;
mod refusals;
