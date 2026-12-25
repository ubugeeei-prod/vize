//! Preserve exported interface identity rather than structurally expanding it.
#[cfg(test)]
mod tests;

use oxc_ast::ast::TSTypeReference;
use vize_carton::CompactString;

use super::super::{Environment, Expansion};
use super::text;

impl Expansion<'_> {
    // The snapshot stops at bare imports inside node_modules. Vue publishes
    // Ref through this barrel, so leave that hop to the host type checker.
    pub(super) fn is_forwarded_vue_ref(&self, module: &str, name: &str) -> bool {
        let Some(owner) = self.world.modules.get(module) else {
            return false;
        };
        let Some(binding) = owner.imports.get(name) else {
            return false;
        };
        if binding.target.specifier != "vue" || binding.exported.as_deref() != Some("Ref") {
            return false;
        }
        let Some(entry) = binding
            .target
            .module
            .as_ref()
            .and_then(|target| self.world.modules.get(target))
        else {
            return false;
        };
        if !entry.complete || entry.exports.contains_key("Ref") {
            return false;
        }
        // Vue 3.6 also re-exports runtime-vapor beside runtime-dom.
        let dom = match entry.star_exports.as_slice() {
            [dom] => dom,
            [dom, vapor] if vapor.specifier == "@vue/runtime-vapor" && vapor.module.is_none() => {
                dom
            }
            _ => return false,
        };
        dom.specifier == "@vue/runtime-dom" && dom.module.is_none()
    }

    pub(super) fn opaque_package_reference(
        &mut self,
        module: &str,
        source: &str,
        reference: &TSTypeReference<'_>,
        env: &Environment,
    ) -> Option<CompactString> {
        use oxc_span::GetSpan;
        let name = text(source, reference.type_name.span())?;
        let owner = self.world.modules.get(module)?;
        if !owner.complete
            || owner.declarations.contains_key(name)
            || owner.unsupported_declarations.contains(name)
        {
            return None;
        }
        let binding = owner.imports.get(name)?;
        let specifier = binding.target.specifier.as_str();
        if specifier.starts_with('/')
            || specifier.is_empty()
            || !specifier
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"@/_$.-+~".contains(&byte))
        {
            return None;
        }
        let target = binding.target.module.as_ref()?;
        let exported = binding.exported.as_deref()?;
        // Named exports are emitted as identifiers, never arbitrary source.
        if exported.is_empty()
            || !exported.bytes().enumerate().all(|(i, byte)| {
                byte == b'_'
                    || byte == b'$'
                    || byte.is_ascii_alphabetic()
                    || (i != 0 && byte.is_ascii_digit())
            })
        {
            return None;
        }
        let root = self.world.modules.get(&self.world.root_module)?;
        if !root.complete {
            return None;
        }
        // Relative spellings belong to their importer. Reuse only a root
        // import resolved to this same module, choosing a stable spelling.
        let relative = specifier.starts_with("./") || specifier.starts_with("../");
        let root_target = root
            .direct_imports
            .values()
            .chain(root.imports.values().map(|binding| &binding.target))
            .filter(|reference| {
                reference.module.as_ref() == Some(target)
                    && if relative {
                        reference.specifier.starts_with("./")
                            || reference.specifier.starts_with("../")
                    } else {
                        reference.specifier == specifier
                    }
            })
            .min_by(|a, b| a.specifier.cmp(&b.specifier))?;
        let specifier = root_target.specifier.as_str();
        if !specifier
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"@/_$.-+~".contains(&byte))
        {
            return None;
        }
        let mut result = self.source("import(\"", specifier, "\").")?;
        self.charge(exported.len())?;
        result.push_str(exported);
        if let Some(arguments) = reference.type_arguments.as_ref() {
            self.charge(2)?;
            result.push('<');
            for (index, argument) in arguments.params.iter().enumerate() {
                if index != 0 {
                    self.charge(2)?;
                    result.push_str(", ");
                }
                let argument = self.render(module, source, argument, env)?;
                self.charge(argument.len())?;
                result.push_str(&argument);
            }
            result.push('>');
        }
        Some(result)
    }
}
