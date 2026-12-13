use oxc_ast::ast::{
    FormalParameters, PropertyKey, TSMappedType, TSMethodSignatureKind, TSSignature, TSType,
};
use vize_carton::CompactString;

use super::{Environment, Expansion, ScopedSlotSignature};

impl Expansion<'_> {
    pub(super) fn members(
        &mut self,
        module: &str,
        source: &str,
        members: &[TSSignature<'_>],
        env: &Environment,
    ) -> Option<Vec<ScopedSlotSignature>> {
        let mut result = Vec::new();
        for member in members {
            let (key, payload, method) = match member {
                TSSignature::TSPropertySignature(property) if !property.computed => (
                    &property.key,
                    self.callback(
                        module,
                        source,
                        &property.type_annotation.as_ref()?.type_annotation,
                        env,
                    )?,
                    false,
                ),
                TSSignature::TSMethodSignature(method)
                    if !method.computed
                        && method.kind == TSMethodSignatureKind::Method
                        && method.type_parameters.is_none()
                        && method.this_param.is_none() =>
                {
                    (
                        &method.key,
                        self.parameter(module, source, &method.params, env)?,
                        true,
                    )
                }
                _ => return None,
            };
            let name = match key {
                PropertyKey::StaticIdentifier(identifier) => identifier.name.as_str(),
                PropertyKey::StringLiteral(literal) => literal.value.as_str(),
                _ => return None,
            };
            // JSON may escape each input byte, then the CompactString owns a
            // second copy. Reserve both before either serialization or copy.
            self.charge(name.len().checked_mul(6)?.checked_add(2)?.checked_mul(2)?)?;
            result.push(ScopedSlotSignature {
                key_type: CompactString::new(serde_json::to_string(name).ok()?),
                payload_type: payload,
                method,
            });
        }
        Some(result)
    }

    pub(super) fn mapped(
        &mut self,
        module: &str,
        source: &str,
        mapped: &TSMappedType<'_>,
        env: &Environment,
    ) -> Option<Vec<ScopedSlotSignature>> {
        // A remap may produce names even when its source domain is empty.
        // Until that condition is represented, retain the whole original map.
        if mapped.name_type.is_some() {
            return None;
        }
        let key_type = self.render(module, source, &mapped.constraint, env)?;
        let mut bound = self.clone_environment(env)?;
        self.charge(mapped.key.name.len())?;
        let key = CompactString::new(mapped.key.name.as_str());
        // A callback referring to the selected mapped key cannot use the
        // entire key domain as a replacement. Preserve the old path instead.
        bound.insert(key, None);
        let payload_type =
            self.callback(module, source, mapped.type_annotation.as_ref()?, &bound)?;
        Some(vec![ScopedSlotSignature {
            key_type,
            payload_type,
            method: false,
        }])
    }

    fn callback(
        &mut self,
        module: &str,
        source: &str,
        ty: &TSType<'_>,
        env: &Environment,
    ) -> Option<CompactString> {
        match ty {
            TSType::TSParenthesizedType(inner) => {
                self.callback(module, source, &inner.type_annotation, env)
            }
            TSType::TSFunctionType(function)
                if function.type_parameters.is_none() && function.this_param.is_none() =>
            {
                self.parameter(module, source, &function.params, env)
            }
            _ => None,
        }
    }

    fn parameter(
        &mut self,
        module: &str,
        source: &str,
        params: &FormalParameters<'_>,
        env: &Environment,
    ) -> Option<CompactString> {
        if params.items.len() > 1 || params.rest.is_some() {
            return None;
        }
        if params.items.is_empty() {
            // A zero-argument callback has an unknown destructured payload.
            // Its separate arity keeps the generated member parameterless.
            self.charge("unknown".len())?;
            self.parameter_counts.push(0);
            return Some(CompactString::new("unknown"));
        }
        let first = params.items.first()?;
        if first.optional {
            return None;
        }
        let ty = &first.type_annotation.as_ref()?.type_annotation;
        self.in_payload = true;
        let payload = self.render(module, source, ty, env);
        self.in_payload = false;
        let payload = payload?;
        self.parameter_counts.push(1);
        Some(payload)
    }
}
