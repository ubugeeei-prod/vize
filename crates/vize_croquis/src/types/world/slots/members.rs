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
            let (key, payload) = match member {
                TSSignature::TSPropertySignature(property) if !property.computed => (
                    &property.key,
                    self.callback(
                        module,
                        source,
                        &property.type_annotation.as_ref()?.type_annotation,
                        env,
                    )?,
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
                    )
                }
                _ => return None,
            };
            let name = match key {
                PropertyKey::StaticIdentifier(identifier) => identifier.name.as_str(),
                PropertyKey::StringLiteral(literal) => literal.value.as_str(),
                _ => return None,
            };
            result.push(ScopedSlotSignature {
                key_type: CompactString::new(serde_json::to_string(name).ok()?),
                payload_type: payload,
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
        let constraint = self.render(module, source, &mapped.constraint, env)?;
        let mut bound = env.clone();
        let key = CompactString::new(mapped.key.name.as_str());
        bound.insert(key.clone(), Some(constraint.clone()));
        let key_type = if let Some(name) = &mapped.name_type {
            self.render(module, source, name, &bound)?
        } else {
            constraint
        };
        // A callback referring to the selected mapped key cannot use the
        // entire key domain as a replacement. Preserve the old path instead.
        bound.insert(key, None);
        let payload_type =
            self.callback(module, source, mapped.type_annotation.as_ref()?, &bound)?;
        Some(vec![ScopedSlotSignature {
            key_type,
            payload_type,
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
        if params.items.len() != 1 || params.rest.is_some() {
            return None;
        }
        let first = params.items.first()?;
        if first.optional {
            return None;
        }
        self.render(
            module,
            source,
            &first.type_annotation.as_ref()?.type_annotation,
            env,
        )
    }
}
