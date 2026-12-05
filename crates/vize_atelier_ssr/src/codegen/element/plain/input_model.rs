//! SSR input property and model expressions.

use super::{
    ElementNode, ExpressionNode, PropNode, RuntimeHelper, SsrCodegenContext, String,
    ToCompactString, cstr, quoted_js_string,
};

impl<'a> SsrCodegenContext<'a> {
    /// Keep option-model locals in this path. The caller's stack check avoids
    /// calling it for options outside a modeled select.
    pub(super) fn process_modeled_option_selection(&mut self, el: &ElementNode<'a>) {
        let Some(model) = self.select_v_model_stack.last() else {
            return;
        };
        let (has_static_selected, value_prop) = Self::option_model_value_prop(el);
        if !has_static_selected {
            let model_exp: String = model.clone();
            self.use_ssr_helper(RuntimeHelper::SsrIncludeBooleanAttr);
            self.use_ssr_helper(RuntimeHelper::SsrLooseContain);
            self.use_ssr_helper(RuntimeHelper::SsrLooseEqual);
            let value_exp = match value_prop {
                Some(PropNode::Attribute(attr)) => attr
                    .value
                    .as_ref()
                    .map(|value| quoted_js_string(value.content)),
                Some(PropNode::Directive(dir)) => {
                    dir.exp.as_ref().map(|exp| self.expression_to_string(exp))
                }
                None => None,
            }
            .unwrap_or_else(|| "null".to_compact_string());
            self.push_option_model_selection(&model_exp, &value_exp);
        }
    }

    /// Build the comparison without formatting or an intermediate text copy.
    /// If the byte count overflows, grow the buffer as pieces are appended.
    pub(crate) fn push_option_model_selection(&mut self, model: &str, value: &str) {
        let parts = [
            "((_ssrIncludeBooleanAttr(Array.isArray(",
            model,
            ") ? _ssrLooseContain(",
            model,
            ", ",
            value,
            ") : _ssrLooseEqual(",
            model,
            ", ",
            value,
            "))) ? \" selected\" : \"\")",
        ];
        let capacity = parts
            .iter()
            .try_fold(0usize, |bytes, part| bytes.checked_add(part.len()))
            .unwrap_or(0);
        #[cfg(target_pointer_width = "64")]
        let mut expression = vize_l0::string_builder::TextBuf::with_capacity(capacity);
        #[cfg(not(target_pointer_width = "64"))]
        let mut expression = String::with_capacity(capacity);
        for part in parts {
            expression.push_str(part);
        }
        #[cfg(target_pointer_width = "64")]
        let expression = expression.into_compact();
        self.push_string_part_dynamic_spanned(
            vize_atelier_core::codegen::document::EmitDocument::from(expression),
        );
    }

    /// An option's first usable value stays borrowed until selection ownership
    /// is known. Continue the existing value lookup for a later static selected;
    /// quoting, expression rewriting and helper registration happen afterward.
    pub(in crate::codegen::element) fn option_model_value_prop<'r>(
        el: &'r ElementNode<'a>,
    ) -> (bool, Option<&'r PropNode<'a>>) {
        let mut value = None;
        for prop in &el.props {
            match prop {
                PropNode::Attribute(attr) => {
                    if attr.name == "selected" {
                        return (true, None);
                    }
                    if value.is_none() && attr.name == "value" && attr.value.is_some() {
                        value = Some(prop);
                    }
                }
                PropNode::Directive(dir)
                    if value.is_none()
                        && dir.name == "bind"
                        && matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == "value")
                        && dir.exp.is_some() =>
                {
                    value = Some(prop);
                }
                _ => {}
            }
        }
        (false, value)
    }

    /// Get an attribute value from an element
    pub(crate) fn get_element_attr_value(&self, el: &ElementNode, name: &str) -> Option<String> {
        use vize_atelier_core::PropNode;

        for prop in &el.props {
            if let PropNode::Attribute(attr) = prop
                && attr.name == name
            {
                return attr.value.as_ref().map(|v| v.content.to_compact_string());
            }
        }
        None
    }

    /// Form model comparisons consume the first authored bound expression
    /// or quoted static value, matching Vue's property lookup.
    pub(in crate::codegen::element) fn model_attr_value(
        &mut self,
        el: &ElementNode,
        name: &str,
    ) -> Option<String> {
        for prop in &el.props {
            match prop {
                PropNode::Attribute(attr) if attr.name == name => {
                    if let Some(value) = &attr.value {
                        return Some(quoted_js_string(value.content));
                    }
                }
                PropNode::Directive(dir) if dir.name == "bind" => {
                    if matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == name)
                        && let Some(exp) = &dir.exp
                    {
                        return Some(self.expression_to_string(exp));
                    }
                }
                _ => {}
            }
        }
        None
    }

    pub(in crate::codegen::element) fn checkbox_model_checked(
        &mut self,
        el: &ElementNode,
        exp: &str,
    ) -> String {
        if let Some(value) = self.model_attr_value(el, "true-value") {
            self.use_ssr_helper(RuntimeHelper::SsrLooseEqual);
            self.use_ssr_helper(RuntimeHelper::SsrLooseContain);
            let input_value = self
                .model_attr_value(el, "value")
                .unwrap_or_else(|| "null".to_compact_string());
            cstr!(
                "Array.isArray({exp}) ? _ssrLooseContain({exp}, {input_value}) : _ssrLooseEqual({exp}, {value})"
            )
        } else {
            self.use_ssr_helper(RuntimeHelper::SsrLooseContain);
            let value = self
                .model_attr_value(el, "value")
                .unwrap_or_else(|| "null".to_compact_string());
            cstr!("Array.isArray({exp}) ? _ssrLooseContain({exp}, {value}) : {exp}")
        }
    }

    /// Return the source expression bound by `:name` (or `v-bind:name`) on
    /// `el`, if any. Used by SSR v-model lowering to find `:type` on
    /// `<input :type="t" v-model>` so the dynamic-model helper kicks in.
    /// (#962)
    pub(in crate::codegen::element) fn get_dynamic_bind_exp(
        &mut self,
        el: &ElementNode,
        name: &str,
    ) -> Option<String> {
        for prop in &el.props {
            let PropNode::Directive(dir) = prop else {
                continue;
            };
            if dir.name != "bind" {
                continue;
            }
            let matches_name = matches!(
                &dir.arg,
                Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == name
            );
            if matches_name && let Some(exp) = &dir.exp {
                return Some(self.expression_to_string(exp));
            }
        }
        None
    }

    pub(super) fn has_dynamic_bind(&self, el: &ElementNode, name: &str) -> bool {
        el.props.iter().any(|prop| {
            let PropNode::Directive(dir) = prop else {
                return false;
            };
            if dir.name != "bind" {
                return false;
            }
            matches!(&dir.arg, Some(ExpressionNode::Simple(arg)) if arg.is_static && arg.content == name)
        })
    }
}
