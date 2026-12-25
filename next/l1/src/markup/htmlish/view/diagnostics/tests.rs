use super::{
    DiagnosticComponent, DiagnosticElementRefusal, DiagnosticTagKind, DiagnosticTemplateComponent,
};
use crate::container::Vue;
use crate::container::vue::DescriptorOptions;
use crate::markup::SurfaceParseOptions;
use crate::markup::{SelectedTemplateComponent, TagAnalysisRefusal};
use vize_shared_lib::config::{VueDialect, VueVersion};
use vize_shared_lib::{Allocator, ErrorCode, SourceRoot};

fn same_selected_facts(
    left: crate::markup::ChildrenView<'_, '_>,
    right: crate::markup::ChildrenView<'_, '_>,
) {
    assert_eq!(left.len(), right.len());
    for (left, right) in left.zip(right) {
        match (left.into_element(), right.into_element()) {
            (Some(left), Some(right)) => {
                let facts = |element: &crate::markup::ElementView<'_, '_>| {
                    element.tag_facts().map(|fact| {
                        (
                            fact.kind(),
                            fact.span(),
                            fact.header_is_literal(),
                            fact.in_table_context(),
                            fact.in_recovery_context(),
                        )
                    })
                };
                assert_eq!(facts(&left), facts(&right));
                same_selected_facts(left.children(), right.children());
            }
            (None, None) => {}
            _ => panic!("different original child category"),
        }
    }
}

#[test]
fn full_diagnostics_keep_selected_lexer_contract_and_original_tree_separate() {
    let arena = Allocator::default();
    for source in [
        "<template><div id='a' ID='b'><span></div></template>",
        "<template><div v-pre><span :a='x' :a='y'></span>{{literal}}</div></template>",
        "<template><template v-pre:mode v-if='ok'><Widget/></template></template>",
        "<template><div v-pre><template v-if='literal'></template></div></template>",
        "<template><div :x..camel='a' v-pre></div></template>",
    ] {
        let descriptor = Vue.observe_descriptor(
            &arena,
            source,
            DescriptorOptions {
                version: VueVersion::V3,
                dialect: VueDialect::Vue,
                template: SurfaceParseOptions::default(),
            },
        );
        let admitted = descriptor.admitted().unwrap();
        let old = SelectedTemplateComponent::parse_in(&arena, admitted)
            .unwrap()
            .unwrap();
        let new = DiagnosticTemplateComponent::parse_in(&arena, admitted)
            .unwrap()
            .unwrap();
        assert_eq!(
            alloc::format!("{:?}", old.component().carrier()),
            alloc::format!("{:?}", new.selected().component().carrier()),
            "{source}"
        );
        assert_eq!(old.component().block(), new.diagnostic_component().block());
        same_selected_facts(old.children(), new.selected().children());
        assert!(core::ptr::eq(
            new.selected().component(),
            new.diagnostic_component().component()
        ));
    }
}

#[test]
fn complete_diagnostics_preserve_global_refusal_including_empty_rewrites() {
    let arena = Allocator::default();
    for (source, code) in [
        (
            "<div id='one' ID='two'></div>",
            ErrorCode::DuplicateAttribute,
        ),
        ("<div><span></div>", ErrorCode::MissingEndTag),
        ("</stray>", ErrorCode::InvalidEndTag),
        ("<div/>", ErrorCode::ExtendPoint),
        (
            "<div :x..camel='value' v-pre></div>",
            ErrorCode::MissingDirectiveModifier,
        ),
    ] {
        let owner =
            DiagnosticComponent::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
                .unwrap();
        assert!(
            owner
                .view()
                .full_diagnostics()
                .iter()
                .any(|error| error.code == code),
            "{source}: {:?}",
            owner.view().full_diagnostics()
        );
        assert!(
            owner.view().component().carrier().errors.is_empty(),
            "{source}"
        );
        assert!(crate::markup::check_fidelity(&owner.view().component().carrier().tree).is_ok());
    }
    let source = "<div/>";
    let owner =
        DiagnosticComponent::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
            .unwrap();
    let error = owner.view().full_diagnostics()[0];
    assert_eq!(
        error.span(source.len() as u32),
        vize_shared_lib::Span::new(0, source.len() as u32)
    );
    assert_eq!(
        error.message(source),
        "Invalid self-closing syntax on non-void HTML element was rewritten as an empty element with an explicit end tag."
    );
}

#[test]
fn default_categories_and_pre_modes_do_not_change_selected_refusals() {
    let arena = Allocator::default();
    let source = "<template v-pre:mode v-if='ok'><Other></Other><slot></slot><template v-if='literal'></template><component></component></template>";
    let owner =
        DiagnosticComponent::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
            .unwrap();
    let view = owner.view();
    let root = view.children().next().unwrap().into_element().unwrap();
    assert_eq!(view.default_kind(&root), Ok(DiagnosticTagKind::Template));
    assert_eq!(view.header_verbatim(&root), Ok(false));
    assert_eq!(view.body_verbatim(&root), Ok(true));
    assert!(matches!(
        root.tag_facts(),
        Err(TagAnalysisRefusal::AmbiguousVerbatim)
    ));
    let expected = [
        DiagnosticTagKind::Component,
        DiagnosticTagKind::Slot,
        DiagnosticTagKind::Element,
        DiagnosticTagKind::Element,
    ];
    for (child, expected) in root.children().zip(expected) {
        let element = child.into_element().unwrap();
        assert_eq!(view.default_kind(&element), Ok(expected));
        assert_eq!(view.header_verbatim(&element), Ok(true));
        assert_eq!(view.body_verbatim(&element), Ok(true));
        assert!(matches!(
            element.tag_facts(),
            Err(TagAnalysisRefusal::AmbiguousVerbatim)
        ));
    }
}

#[test]
fn exact_pre_inherited_template_keeps_existing_lint_refusal() {
    let arena = Allocator::default();
    let source = "<div v-pre><template v-if='literal'></template></div>";
    let owner =
        DiagnosticComponent::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
            .unwrap();
    let view = owner.view();
    let root = view.children().next().unwrap().into_element().unwrap();
    let template = root.children().next().unwrap().into_element().unwrap();
    assert_eq!(view.default_kind(&template), Ok(DiagnosticTagKind::Element));
    assert!(matches!(
        template.tag_facts(),
        Err(TagAnalysisRefusal::InheritedTemplate)
    ));
}

#[test]
fn foreign_namespaces_and_components_do_not_get_html_self_close_diagnostics() {
    let arena = Allocator::default();
    for source in [
        "<Widget/>",
        "<path/>",
        "<svg><path/></svg>",
        "<math><mi/></math>",
        "<br/>",
        "<slot/>",
    ] {
        let owner =
            DiagnosticComponent::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
                .unwrap();
        assert!(
            owner.view().full_diagnostics().is_empty(),
            "{source}: {:?}",
            owner.view().full_diagnostics()
        );
    }
    for source in [
        "<svg><foreignObject><div/></foreignObject></svg>",
        "<div v-pre><component/></div>",
    ] {
        let owner =
            DiagnosticComponent::parse_in(&arena, SourceRoot::new(source).unwrap().whole_block())
                .unwrap();
        assert!(
            owner
                .view()
                .full_diagnostics()
                .iter()
                .any(|error| error.code == ErrorCode::ExtendPoint),
            "{source}"
        );
    }
}

#[test]
fn views_refuse_equal_bytes_from_another_owner_and_missing_headers() {
    let arena = Allocator::default();
    let block = SourceRoot::new("<div></div>").unwrap().whole_block();
    let one = DiagnosticComponent::parse_in(&arena, block).unwrap();
    let two = DiagnosticComponent::parse_in(&arena, block).unwrap();
    let foreign = two
        .view()
        .children()
        .next()
        .unwrap()
        .into_element()
        .unwrap();
    assert_eq!(
        one.view().default_kind(&foreign),
        Err(DiagnosticElementRefusal::DifferentOwner)
    );
    assert_eq!(
        one.view().header_verbatim(&foreign),
        Err(DiagnosticElementRefusal::DifferentOwner)
    );
    assert_eq!(
        one.view().body_verbatim(&foreign),
        Err(DiagnosticElementRefusal::DifferentOwner)
    );
    let incomplete =
        DiagnosticComponent::parse_in(&arena, SourceRoot::new("<div").unwrap().whole_block())
            .unwrap();
    let element = incomplete
        .view()
        .children()
        .next()
        .unwrap()
        .into_element()
        .unwrap();
    assert_eq!(
        incomplete.view().default_kind(&element),
        Err(DiagnosticElementRefusal::IncompleteHeader)
    );
}

#[test]
fn private_facts_do_not_grow_original_event_or_token_layout() {
    use crate::markup::htmlish::{
        event::Event,
        surface::{TagKindInfo, Token},
    };
    assert_eq!(core::mem::size_of::<Event>(), 12);
    assert_eq!(core::mem::size_of::<Option<TagKindInfo>>(), 1);
    assert_eq!(
        core::mem::size_of::<Token<'_>>(),
        2 * core::mem::size_of::<&str>() + 8
    );
}
