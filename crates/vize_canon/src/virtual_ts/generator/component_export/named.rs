//! Give mirror declarations an identity only when the full original type is equal.

use vize_carton::{String, append, cstr};

use super::ComponentNames;
use crate::virtual_ts::types::VirtualTsCheckOptions;

/// How the generated default export is spelled.
#[derive(Clone, Copy, PartialEq, Eq)]
pub(in crate::virtual_ts::generator) enum DefaultExport<'a> {
    /// A Content Mapper type name prints as the component.
    Type(&'a str),
    /// A checked component's type, named after its file, prints as the
    /// component; its options join it inline.
    Checked(&'a str),
    /// Declarations will be emitted: name the component so a declaration
    /// consumer references it instead of serializing every registered child.
    Declaration,
    /// Checking only reads the anonymous type.
    Value,
}

impl<'a> DefaultExport<'a> {
    pub(in crate::virtual_ts::generator) fn new(
        names: Option<&'a ComponentNames>,
        checks: VirtualTsCheckOptions,
    ) -> Self {
        match names {
            Some(names) if names.value.is_some() => Self::Type(names.type_name()),
            _ if checks.component_declaration_names => Self::Declaration,
            Some(names) => Self::Checked(names.type_name()),
            None => Self::Value,
        }
    }
}

pub(super) struct Names {
    pub(super) original: String,
    equal: String,
    intersection: String,
    can_name: String,
    base: String,
    named: String,
}

impl Names {
    pub(super) fn fresh(source: &str) -> Option<Self> {
        // Escaped identifiers need decoded lexical facts. Retain the original
        // spelling until that case can be proved without another parser pass.
        if source.contains("\\u") {
            return None;
        }
        (0..16).find_map(|index| {
            let prefix = cstr!("__vizeComponent{index}_");
            if memchr::memmem::find(source.as_bytes(), prefix.as_bytes()).is_some() {
                return None;
            }
            Some(Self {
                original: cstr!("{prefix}Original"),
                equal: cstr!("{prefix}Equal"),
                intersection: cstr!("{prefix}Intersection"),
                can_name: cstr!("{prefix}CanName"),
                base: cstr!("{prefix}Base"),
                named: cstr!("{prefix}Named"),
            })
        })
    }

    pub(super) fn emit(&self, ts: &mut crate::virtual_ts::TextBuf) {
        let Self {
            original,
            equal,
            intersection,
            can_name,
            base,
            named,
        } = self;
        append!(
            *ts,
            "type {equal}<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? (<T>() => T extends B ? 1 : 2) extends (<T>() => T extends A ? 1 : 2) ? true : false : false;\n\
type {intersection}<T> = (T extends unknown ? (value: T) => void : never) extends (value: infer I) => void ? I : never;\n\
type {can_name}<T, I = {intersection}<T>> = 0 extends 1 & T ? false : [T] extends [never] ? false : [I] extends [never] ? false : [T] extends [object] ? {equal}<T, I> : false;\n\
type {base} = {can_name}<{original}> extends true ? {intersection}<{original}> : {{}};\n\
export interface {named} extends {base} {{}}\n\
declare const __vize_component__: {equal}<{original}, {named}> extends true ? {named} : {original};\n"
        );
    }
}

#[cfg(test)]
mod tests {
    use super::Names;
    use vize_carton::{String, append};

    #[test]
    fn generated_names_cannot_capture_any_existing_reference() {
        let names = Names::fresh("type X = __vizeComponent0_Original;").unwrap();
        assert_eq!(names.original, "__vizeComponent1_Original");
        assert!(Names::fresh("type X = \\u005f_vizeComponent0_Original;").is_none());
        let mut occupied = String::default();
        for index in 0..16 {
            append!(occupied, "__vizeComponent{index}_Original ");
        }
        assert!(Names::fresh(&occupied).is_none());
    }
}
