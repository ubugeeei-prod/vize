//! Materialize the complete authored import product from either reader.
use vize_atelier_core::Parser;
use vize_ir_l1_to_l2::native_file::{
    ComponentImportRefusal, NativeSfcObservation, SetupComponentImports,
};
use vize_semantic::{Croquis, Drawer, DrawerOptions, facts::component_identity};
use vize_shared_lib::{Allocator, Span};

#[derive(Debug, PartialEq, Eq)]
pub(super) struct Site {
    pub(super) tag: String,
    pub(super) name: Span,
    pub(super) module: String,
    pub(super) export: String,
}

pub(super) fn product(
    owner: &NativeSfcObservation<'_>,
) -> Result<Vec<Site>, ComponentImportRefusal> {
    Ok(retained_product(&owner.setup_component_imports()?))
}

pub(super) fn retained_product(imports: &SetupComponentImports<'_, '_>) -> Vec<Site> {
    imports
        .sites()
        .iter()
        .map(|site| Site {
            tag: site.tag().into(),
            name: site.name_span(),
            module: site.module().into(),
            export: site.export().into(),
        })
        .collect()
}

pub(super) fn draw(source: &str) -> (Croquis, u32, usize) {
    let descriptor = vize_compiler_sfc::parse_sfc(source, Default::default()).unwrap();
    draw_descriptor(&descriptor)
}

pub(super) fn draw_descriptor(
    descriptor: &vize_compiler_sfc::SfcDescriptor<'_>,
) -> (Croquis, u32, usize) {
    let template = descriptor.template.as_ref().unwrap();
    let arena = Allocator::new();
    let (root, issues) = Parser::new(&arena, &template.content).parse();
    let mut drawer = Drawer::with_options(DrawerOptions {
        analyze_script: true,
        track_usage: true,
        ..Default::default()
    });
    drawer.draw_script_setup(&descriptor.script_setup.as_ref().unwrap().content);
    drawer.draw_template(&root);
    (drawer.finish(), template.loc.start as u32, issues.len())
}

pub(super) fn original(source: &str, croquis: &Croquis, start: u32) -> Vec<Site> {
    let mut rows = Vec::new();
    for usage in &croquis.component_usages {
        let first = start + usage.start + 1;
        let tag = source[first as usize..]
            .split(|c: char| c.is_ascii_whitespace() || matches!(c, '>' | '/'))
            .next()
            .unwrap();
        let identity = component_identity(croquis, &usage.name);
        rows.push(Site {
            tag: tag.into(),
            name: Span::new(first, first + tag.len() as u32),
            module: identity.module.unwrap_or_default().as_str().into(),
            export: identity.export_name.as_str().into(),
        });
    }
    rows.sort_unstable_by_key(|site| site.name.start);
    rows
}
