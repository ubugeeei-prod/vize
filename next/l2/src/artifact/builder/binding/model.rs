//! Only a retained original Model can introduce this attached contract.

use super::super::{Builder, L2TemplateError, Owner, check};
use crate::expr::ExprRef;
use crate::file::NativeL2IrModelKind;
use crate::lang::js::NativeModelInput;
use crate::op::{Attribute, BindingContract, BindingOp, ModelOp, Namespace};
use vize_shared_lib::{Box, id::NodeId};

impl<'a> Builder<'a> {
    pub(in crate::artifact::builder) fn native_model(
        &mut self,
        input: &NativeModelInput<'a>,
        kind: NativeL2IrModelKind,
    ) -> Result<(NodeId, core::ptr::NonNull<ModelOp<'a>>), L2TemplateError> {
        let span = input.attribute_span().ok_or(L2TemplateError::InvalidSpan {
            node: None,
            span: input.operand().name_span(),
        })?;
        let expression = input.expression().ok_or(L2TemplateError::InvalidSpan {
            node: None,
            span: input.operand().value_span(),
        })?;
        let frame = self
            .frames
            .last()
            .ok_or(L2TemplateError::BindingWithoutOwner { span })?;
        if !matches!(&frame.owner, Owner::Element { tag: "input", namespace: Namespace::Html, attributes } if match kind {
            NativeL2IrModelKind::Text => attributes.is_empty(),
            NativeL2IrModelKind::Checkbox => matches!(attributes.as_slice(), [attribute] if attribute.name == "type" && attribute.value == Some("checkbox")),
        }) || !frame.bindings.is_empty()
        {
            return Err(L2TemplateError::BindingWithoutOwner { span });
        }
        if frame.children_started {
            return Err(L2TemplateError::BindingAfterChild {
                node: frame.id,
                span,
            });
        }
        let id = self.prepare(span)?;
        if !input.matches_expression(expression)
            || !core::ptr::eq(
                input.operand().syntax().source().authored_root(),
                self.parts.source,
            )
        {
            return Err(L2TemplateError::MismatchedJsSource {
                node: id,
                span: expression.span,
            });
        }
        check::owned_span(
            self.parts.source,
            id,
            input.operand().name_span(),
            Some(span),
        )?;
        check::owned_span(
            self.parts.source,
            id,
            input.operand().value_span(),
            Some(span),
        )?;
        check::expression(self.parts.source, id, ExprRef::Js(expression), span)?;
        let mut attributes = vize_shared_lib::Vec::new_in(&self.allocator);
        if let Some(modifier) = input
            .operand()
            .trim_span()
            .or(input.operand().lazy_span())
            .or(input.operand().number_span())
        {
            check::owned_span(self.parts.source, id, modifier, Some(span))?;
            attributes.push(Attribute {
                name: modifier.slice(self.parts.source),
                value: None,
                span: modifier,
            });
        }
        let model = Box::new_in(
            ModelOp {
                contract: BindingContract {
                    read: ExprRef::Js(expression),
                    write: ExprRef::Js(expression),
                },
                argument: None,
                attributes,
                span,
            },
            &self.allocator,
        );
        let original = core::ptr::NonNull::from(model.as_ref());
        let frame = self
            .frames
            .last_mut()
            .ok_or(L2TemplateError::BindingWithoutOwner { span })?;
        let _ = self.walk.mint_attached();
        frame.bindings.push(BindingOp::Model(model));
        Ok((id, original))
    }
}
