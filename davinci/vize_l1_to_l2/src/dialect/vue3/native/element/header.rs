// Vue native element header and structural directive selection.

use super::{Context, Directive, NativeHoleKind, PreparedAttribute};
use crate::native::ConstructionFactory;
use crate::native::construction::ConstructionAttributes;
use vize_l0::Span;
use vize_l1::framework::vue::directive::DirectivePrefix;
use vize_l1::framework::vue::version::v3::directive::DirectiveKind;
use vize_l1::markup::{Element, ElementClose};
use vize_l2::op::Namespace;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::native) enum HeaderAdmission {
    Ready,
    PreCarrier,
    MissingOwner,
    UnsupportedTag,
}

/// The exact carrier plus the only prepared observation of its attributes.
pub(in crate::native) struct PreparedElement<'surface, 'a, A> {
    pub carrier: &'surface Element<'a>,
    pub span: Span,
    pub admission: HeaderAdmission,
    pub tag: &'a str,
    pub namespace: Namespace,
    pub children_namespace: Namespace,
    pub native: bool,
    pub attributes: A,
    pub directives: vize_l0::Vec<'a, Directive>,
}

/// Validated source ordinals, bound to their original carrier, consumed once.
#[derive(Default)]
pub(in crate::native) struct StructuralHeadMask<'mask> {
    carrier: Option<&'mask Element<'mask>>,
    ordinals: &'mask [usize],
}

impl StructuralHeadMask<'_> {
    pub(in crate::native) fn belongs_to(&self, carrier: &Element<'_>) -> bool {
        self.carrier
            .is_none_or(|original| core::ptr::eq(original, carrier))
    }

    pub(in crate::native) fn consumes(&self, ordinal: usize) -> bool {
        self.ordinals.contains(&ordinal)
    }
}

impl<'a> Context<'_, 'a> {
    pub(in crate::native) fn prepare_element_header<'surface, R: ConstructionFactory<'a>>(
        &mut self,
        region: &mut R,
        carrier: &'surface Element<'a>,
        parent: Namespace,
    ) -> PreparedElement<'surface, 'a, R::Attributes> {
        let opening = self.token_span(&carrier.open.lt_name);
        let end = match &carrier.close {
            ElementClose::Present(close) if !close.gt.is_missing() => {
                Some(self.token_span(&close.gt).end)
            }
            ElementClose::NotExpected if !carrier.open.gt.is_missing() => {
                Some(self.token_span(&carrier.open.gt).end)
            }
            _ => None,
        };
        let span = Span::new(opening.start, end.unwrap_or(opening.end));
        if end.is_none() {
            self.hole(region, NativeHoleKind::MissingMarkup, opening);
        }
        let mut attributes = region.attributes(self.allocator);
        let mut directives = vize_l0::Vec::new_in(&self.allocator);
        let pre = carrier.open.is_verbatim();
        let mut component_name = None;
        let mut selector = None;
        let mut is_seen = false;
        if !pre {
            for (ordinal, original) in carrier.open.attrs.iter().enumerate() {
                match self.attribute(region, ordinal, original) {
                    Some(PreparedAttribute::Static(attribute)) => {
                        if attribute.name == "is"
                            && !is_seen
                            && !matches!(carrier.tag(), "component" | "Component" | "slot")
                        {
                            is_seen = true;
                            component_name =
                                attribute.value.and_then(|value| value.strip_prefix("vue:"));
                            if component_name.is_some() {
                                if carrier.tag() != "template" {
                                    continue;
                                }
                                selector = Some(attributes.len());
                            }
                        }
                        attributes.push(ordinal, original, attribute);
                    }
                    Some(PreparedAttribute::Directive(directive)) => {
                        directives.push(directive);
                    }
                    None => {}
                }
            }
        }
        let tag = carrier.tag();
        if tag == "template"
            && directives.iter().any(|directive| {
                matches!(
                    DirectiveKind::of(&directive.head, self.block().root_source()),
                    DirectiveKind::If
                        | DirectiveKind::ElseIf
                        | DirectiveKind::Else
                        | DirectiveKind::For
                        | DirectiveKind::Slot
                )
            })
        {
            component_name = None;
        }
        if component_name.is_some()
            && let Some(ordinal) = selector
        {
            if !attributes.remove_slot(ordinal) {
                self.hole(region, NativeHoleKind::DirectiveSyntax, span);
            }
        }
        let unsupported = (tag != "template" || component_name.is_none())
            && matches!(
                tag,
                "template" | "slot" | "component" | "script" | "style" | "annotation-xml"
            );
        let admission = if pre {
            // The actual native mode was checked before ignored attribute work.
            // Retained raw descendants must never be re-admitted.
            self.hole(region, NativeHoleKind::PreCarrier, span);
            HeaderAdmission::PreCarrier
        } else if end.is_none() {
            HeaderAdmission::MissingOwner
        } else if unsupported {
            self.hole(region, NativeHoleKind::UnsupportedTag, opening);
            HeaderAdmission::UnsupportedTag
        } else {
            HeaderAdmission::Ready
        };
        let namespace = match (parent, tag) {
            (_, "svg") => Namespace::Svg,
            (_, "math") => Namespace::MathMl,
            _ => parent,
        };
        let children_namespace = match (namespace, tag) {
            (Namespace::Svg, "foreignObject" | "desc" | "title") => Namespace::Html,
            (Namespace::MathMl, "mi" | "mo" | "mn" | "ms" | "mtext") => Namespace::Html,
            _ => namespace,
        };
        PreparedElement {
            carrier,
            span,
            admission,
            tag: component_name.unwrap_or(tag),
            namespace,
            children_namespace,
            native: component_name.is_none()
                && (vize_l0::is_html_tag(tag)
                    || vize_l0::is_svg_tag(tag)
                    || vize_l0::is_math_ml_tag(tag)),
            attributes,
            directives,
        }
    }

    pub(in crate::native) fn structural_mask<'mask, A>(
        &self,
        header: &PreparedElement<'mask, 'a, A>,
        ordinals: &'mask [usize],
    ) -> Result<StructuralHeadMask<'mask>, NativeHoleKind> {
        for (at, ordinal) in ordinals.iter().enumerate() {
            if ordinals
                .get(..at)
                .is_some_and(|previous| previous.contains(ordinal))
            {
                return Err(NativeHoleKind::DirectiveSyntax);
            }
            let Some(directive) = header
                .directives
                .iter()
                .find(|head| head.ordinal == *ordinal)
            else {
                return Err(NativeHoleKind::DirectiveSyntax);
            };
            let name = self
                .block()
                .root_source()
                .get(directive.head.name.start as usize..directive.head.name.end as usize);
            if directive.head.prefix != DirectivePrefix::Full
                || !matches!(
                    name.map(DirectiveKind::from_full_name),
                    Some(
                        DirectiveKind::If
                            | DirectiveKind::ElseIf
                            | DirectiveKind::Else
                            | DirectiveKind::For
                    )
                )
                || directive.head.arg.is_some()
                || directive.head.modifiers.start != directive.head.modifiers.end
            {
                return Err(NativeHoleKind::DirectiveSyntax);
            }
        }
        Ok(StructuralHeadMask {
            carrier: Some(header.carrier),
            ordinals,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::{Context, HeaderAdmission, NativeHoleKind, StructuralHeadMask};
    use crate::native::construction::Diagnostic;
    use crate::native::{NativeComponent, NativeObservations};
    use alloc::vec::Vec;
    use vize_l0::{Allocator, SourceRoot, cstr};
    use vize_l1::embed::Lang;
    use vize_l1::markup::SurfaceChild;
    use vize_l2::artifact::Builder;
    use vize_l2::op::{Namespace, Op};

    fn context<'component, 'a>(
        a: &'a Allocator,
        component: &'component NativeComponent<'a>,
        observations: &'component mut NativeObservations<'a>,
    ) -> Context<'component, 'a> {
        Context {
            #[cfg(feature = "component-text-condense")]
            text_lane: None,
            allocator: a,
            component: crate::native::block::component_input(component),
            lang: Lang::Js,
            holes: &mut observations.holes,
            diagnostics: &mut observations.diagnostics,
            embeds: &mut observations.embeds,
            rejected_syntax: &mut observations.rejected_syntax,
        }
    }

    #[test]
    fn moved_prepared_header_keeps_original_ordinals_and_once_decoded_attribute_pointer() {
        let a = Allocator::default();
        let file = "<div title=\"a&amp;b\" v-if=\"ok\" plain=\"x\" v-for=\"item in items\" :id=\"item.id\">text</div>";
        let component =
            NativeComponent::parse_in(&a, SourceRoot::new(file).unwrap().whole_block()).unwrap();
        let [SurfaceChild::Element(carrier)] = component.carrier().tree.children.as_slice() else {
            panic!("actual native carrier");
        };
        let mut observations = NativeObservations::new();
        let mut cx = context(&a, &component, &mut observations);
        let mut builder = Builder::new(&a, file).unwrap();
        let decoded;
        {
            let mut region = builder.region();
            let mut region = Diagnostic::new(&mut region);
            let header = cx.prepare_element_header(&mut region, carrier, Namespace::Html);
            assert!(core::ptr::eq(header.carrier, carrier.as_ref()));
            assert_eq!(header.admission, HeaderAdmission::Ready);
            assert_eq!(
                header
                    .directives
                    .iter()
                    .map(|head| head.ordinal)
                    .collect::<Vec<_>>(),
                [1, 3, 4]
            );
            decoded = header.attributes.first().unwrap().value.unwrap();
            assert_eq!(decoded, "a&b");
            let mask = cx.structural_mask(&header, &[1]).unwrap();
            cx.element_body(&mut region, header, mask, (Namespace::Html, None));
        }
        let artifact = builder.finish().unwrap();
        let [Op::Element(owner)] = artifact.root().ops.as_slice() else {
            panic!("real minted owner");
        };
        assert!(core::ptr::eq(
            owner.attributes.first().unwrap().value.unwrap().as_ptr(),
            decoded.as_ptr()
        ));
        assert_eq!(owner.attributes.len(), 2);
        assert_eq!(owner.bindings.len(), 1);
        assert_eq!(artifact.node_count(), 3);
        assert_eq!(cx.embeds.len(), 1);
        assert_eq!(cx.embeds.first().unwrap().syntax.source().text(), "item.id");
        // Masking v-if must preserve the actual same-carrier For directive.
        assert_eq!(cx.holes.len(), 1);
        assert_eq!(cx.holes.first().unwrap().kind, NativeHoleKind::Directive);
        let span = cx.holes.first().unwrap().span;
        assert_eq!(
            file.get(span.start as usize..span.end as usize),
            Some("v-for=\"item in items\"")
        );
    }

    #[test]
    fn a_mask_for_another_actual_carrier_cannot_suppress_this_headers_directive() {
        let a = Allocator::default();
        let file = "<p v-if=\"a\">one</p><p v-if=\"b\">two</p>";
        let component =
            NativeComponent::parse_in(&a, SourceRoot::new(file).unwrap().whole_block()).unwrap();
        let [SurfaceChild::Element(first), SurfaceChild::Element(second)] =
            component.carrier().tree.children.as_slice()
        else {
            panic!("actual sibling carriers");
        };
        let mut observations = NativeObservations::new();
        let mut cx = context(&a, &component, &mut observations);
        let mut builder = Builder::new(&a, file).unwrap();
        {
            let mut region = builder.region();
            let mut region = Diagnostic::new(&mut region);
            let first = cx.prepare_element_header(&mut region, first, Namespace::Html);
            let second = cx.prepare_element_header(&mut region, second, Namespace::Html);
            let mask = cx.structural_mask(&first, &[0]).unwrap();
            cx.element_body(&mut region, second, mask, (Namespace::Html, None));
        }
        let artifact = builder.finish().unwrap();
        assert_eq!(artifact.node_count(), 2);
        assert_eq!(cx.holes.len(), 2);
        assert_eq!(
            cx.holes.first().unwrap().kind,
            NativeHoleKind::DirectiveSyntax
        );
        let [_, second] = cx.holes.as_slice() else {
            panic!("two retained carrier refusals");
        };
        assert_eq!(second.kind, NativeHoleKind::Directive);
        assert!(cx.embeds.is_empty());
        let [Op::Element(owner)] = artifact.root().ops.as_slice() else {
            panic!("second carrier")
        };
        let [Op::Text(text)] = owner.children.ops.as_slice() else {
            panic!("retained second body")
        };
        assert_eq!(text.content, "two");
    }

    #[test]
    fn invalid_source_ordinals_and_nonstructural_heads_refuse_before_any_node_or_embed_mint() {
        for attribute in [
            "title=\"x\"",
            ":id=\"bad +\"",
            "@click=\"bad +\"",
            "v-if:arg=\"bad +\"",
            "v-if.mod=\"bad +\"",
        ] {
            let a = Allocator::default();
            let file = cstr!("<p {attribute} v-if=\"good\">body</p>");
            let component =
                NativeComponent::parse_in(&a, SourceRoot::new(&file).unwrap().whole_block())
                    .unwrap();
            let [SurfaceChild::Element(carrier)] = component.carrier().tree.children.as_slice()
            else {
                panic!("native carrier")
            };
            let mut observations = NativeObservations::new();
            let mut cx = context(&a, &component, &mut observations);
            let mut builder = Builder::new(&a, &file).unwrap();
            {
                let mut region = builder.region();
                let mut region = Diagnostic::new(&mut region);
                let header = cx.prepare_element_header(&mut region, carrier, Namespace::Html);
                for ordinals in [&[0][..], &[1, 1], &[20]] {
                    assert!(
                        matches!(
                            cx.structural_mask(&header, ordinals),
                            Err(NativeHoleKind::DirectiveSyntax)
                        ),
                        "{attribute}: {ordinals:?}"
                    );
                }
                assert!(cx.structural_mask(&header, &[1]).is_ok());
            }
            assert_eq!(builder.finish().unwrap().node_count(), 0);
            assert!(cx.embeds.is_empty());
        }
    }

    #[test]
    fn prepared_pre_carrier_and_missing_owner_keep_original_facts_without_duplicate_admission() {
        // A `<template v-pre>` header is admitted before its carrier and emits no
        // nodes; an ordinary element emits itself and its child.
        for (file, pre_carrier, nodes) in [
            ("<template v-pre><p :id=\"bad +\">{{bad +}}</p>", true, 0),
            ("<div><p>kept</p>", false, 2),
        ] {
            let a = Allocator::default();
            let component =
                NativeComponent::parse_in(&a, SourceRoot::new(file).unwrap().whole_block())
                    .unwrap();
            let [SurfaceChild::Element(carrier)] = component.carrier().tree.children.as_slice()
            else {
                panic!("original carrier")
            };
            let mut observations = NativeObservations::new();
            let mut cx = context(&a, &component, &mut observations);
            let mut builder = Builder::new(&a, file).unwrap();
            {
                let mut region = builder.region();
                let mut region = Diagnostic::new(&mut region);
                let header = cx.prepare_element_header(&mut region, carrier, Namespace::Html);
                let holes = cx.holes.len();
                let pre = header.admission == HeaderAdmission::PreCarrier;
                cx.element_body(
                    &mut region,
                    header,
                    StructuralHeadMask::default(),
                    (Namespace::Html, None),
                );
                assert_eq!(cx.holes.len(), holes);
                assert!(cx.embeds.is_empty());
                assert_eq!(pre, pre_carrier);
            }
            assert_eq!(builder.finish().unwrap().node_count(), nodes);
        }
    }
}

#[cfg(test)]
mod ordinary_layout_tests {
    use super::{HeaderAdmission, PreparedElement};
    use crate::native::pattern::Directive;
    use vize_l0::Span;
    use vize_l1::markup::Element;
    use vize_l2::op::{Attribute, Namespace};

    #[test]
    fn ordinary_prepared_header_retains_every_original_field_offset() {
        // The complete original header definition is the layout witness, not
        // a budget derived from the new generic header under test.
        struct Original<'surface, 'a> {
            carrier: &'surface Element<'a>,
            span: Span,
            admission: HeaderAdmission,
            tag: &'a str,
            namespace: Namespace,
            children_namespace: Namespace,
            native: bool,
            attributes: vize_l0::Vec<'a, Attribute<'a>>,
            directives: vize_l0::Vec<'a, Directive>,
        }
        type Current = PreparedElement<'static, 'static, vize_l0::Vec<'static, Attribute<'static>>>;
        type Before = Original<'static, 'static>;
        assert_eq!(
            core::mem::size_of::<Current>(),
            core::mem::size_of::<Before>()
        );
        assert_eq!(
            core::mem::align_of::<Current>(),
            core::mem::align_of::<Before>()
        );
        macro_rules! same_offset {
            ($field:ident) => {
                assert_eq!(
                    core::mem::offset_of!(Current, $field),
                    core::mem::offset_of!(Before, $field)
                );
            };
        }
        same_offset!(carrier);
        same_offset!(span);
        same_offset!(admission);
        same_offset!(tag);
        same_offset!(namespace);
        same_offset!(children_namespace);
        same_offset!(native);
        same_offset!(attributes);
        same_offset!(directives);
    }
}
