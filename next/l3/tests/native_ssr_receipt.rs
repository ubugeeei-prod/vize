use vize_ir_l1::{
    container::{Vue, vue::DescriptorOptions},
    markup::{SelectedTemplateComponent, SurfaceParseOptions},
};
use vize_ir_l2::lang::js::{NativeTemplateL2Ir, NativeTemplateOwner};
use vize_ir_l3::decision::ssr::{
    SsrPart, SsrTemplateBuildError, SsrUnsupported, build_template_ssr_decisions,
};
use vize_shared_lib::{
    Allocator, Span,
    config::{VueDialect, VueVersion},
};

fn completed<'a>(
    arena: &'a Allocator,
    source: &'a str,
) -> Result<NativeTemplateL2Ir<'a>, &'static str> {
    let component = {
        let descriptor = Vue.observe_descriptor(
            arena,
            source,
            DescriptorOptions {
                version: VueVersion::V3,
                dialect: VueDialect::Vue,
                template: SurfaceParseOptions::default(),
            },
        );
        SelectedTemplateComponent::parse_in(arena, descriptor.admitted().map_err(|_| "descriptor")?)
            .map_err(|_| "template parse")?
            .ok_or("selected template")?
    };
    let mut owner = NativeTemplateOwner::new(component).map_err(|_| "owner")?;
    {
        let mut walk = owner.begin().map_err(|_| "begin walk")?;
        let selected = walk.selected();
        for child in selected.children() {
            walk.child(child).map_err(|_| "child walk")?;
        }
        walk.complete().map_err(|_| "complete walk")?;
    }
    Ok(core::hint::black_box(owner.finish()))
}

#[test]
fn original_completed_owner_supplies_all_ssr_decisions_after_descriptor_drop() {
    for source in [
        "<template></template>",
        "<template>hé世界<!--original-->tail</template>",
        "<template><div><br/><p>hé</p></div></template>",
    ] {
        let arena = Allocator::default();
        let output = completed(&arena, source).unwrap();
        let file = output.file().unwrap();
        let original = file.artifact().provenance().to_vec();
        let receipt = build_template_ssr_decisions(output.view().unwrap()).unwrap();
        assert!(core::ptr::eq(receipt.owner(), &output));
        assert!(core::ptr::eq(receipt.l2ir(), file));
        assert!(core::ptr::eq(receipt.artifact(), file.artifact()));
        assert!(core::ptr::eq(receipt.artifact().source(), source));
        assert_eq!(
            receipt.tables().nodes.len(),
            file.artifact().node_count() as usize
        );
        assert_eq!(receipt.artifact().provenance(), original);
        let facts = receipt.ssr().unwrap();
        assert!(facts.unsupported().is_empty());
        for part in facts.parts() {
            let span = match part {
                SsrPart::Open { element, .. } | SsrPart::Close { element, .. } => element.span,
                SsrPart::Text { text, .. } => text.span,
                SsrPart::Comment { comment, .. } => comment.span,
                SsrPart::Interpolation { interpolation, .. } => interpolation.span,
            };
            assert!(source.get(span.start as usize..span.end as usize).is_some());
        }
    }
}

#[test]
fn every_authentic_style_block_refuses_before_output_authority_is_returned() {
    for source in [
        "<template><div/></template><style></style>",
        "<style scoped>div{color:red}</style><template><div/></template>",
        "<template><div/></template><style lang=scss>$x:red;</style>",
    ] {
        let arena = Allocator::default();
        let output = completed(&arena, source).unwrap();
        assert!(output.selected().has_styles());
        let Err(error) = build_template_ssr_decisions(output.view().unwrap()) else {
            panic!("styled source cannot mint this bounded receipt");
        };
        assert_eq!(
            error,
            SsrTemplateBuildError::StyledSource {
                span: Span::new(0, source.len() as u32),
            }
        );
    }
}

#[test]
fn original_search_role_remains_an_exact_whole_view_semantic_refusal() {
    let arena = Allocator::default();
    let source = "<template><div><search/></div></template>";
    let output = completed(&arena, source).unwrap();
    let receipt = build_template_ssr_decisions(output.view().unwrap()).unwrap();
    let rejected = &receipt.ssr().unwrap().unsupported()[0];
    assert_eq!(rejected.reason, SsrUnsupported::ElementSemantics);
    assert_eq!(rejected.node.index(), 1);
    assert_eq!(
        source.get(rejected.span.start as usize..rejected.span.end as usize),
        Some("<search/>")
    );
}
