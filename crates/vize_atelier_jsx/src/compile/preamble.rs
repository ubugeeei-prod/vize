//! Deduplicating the per-component runtime-helper preambles of one module.

use super::JsxComponent;
use crate::{DomRuntimeSource, JsxDiagnostic, JsxDomRuntimeImports};
use vize_l0::{FxHashSet, String};

/// The canonical route consumes the actual ordered import packet. The recorded
/// boundary preserves auxiliary declarations without reparsing helper names.
pub(super) fn merge_component_preambles(
    components: &[JsxComponent],
    imports: &[JsxDomRuntimeImports],
) -> Result<String, JsxDiagnostic> {
    if imports.is_empty() {
        return Ok(merge_preambles(
            components.iter().map(JsxComponent::preamble),
        ));
    }
    let invalid =
        || JsxDiagnostic::error("canonical DOM import packet does not match its root", 0, 0);
    let mut next = imports.iter().peekable();
    let mut preambles = Vec::with_capacity(components.len());
    for (index, component) in components.iter().enumerate() {
        if next.peek().is_some_and(|packet| packet.root_index < index) {
            return Err(invalid());
        }
        let Some(packet) = next.next_if(|packet| packet.root_index == index) else {
            preambles.push(std::borrow::Cow::Borrowed(component.preamble()));
            continue;
        };
        if !matches!(component, JsxComponent::Vdom(_)) {
            return Err(invalid());
        }
        let DomRuntimeSource::Module(module) = &packet.runtime else {
            return Err(invalid());
        };
        let mut actual = String::default();
        if !packet.imports.is_empty() {
            actual.push_str("import { ");
            for (position, import) in packet.imports.iter().enumerate() {
                if position > 0 {
                    actual.push_str(", ");
                }
                actual.push_str(import.export);
                actual.push_str(" as ");
                actual.push_str(import.alias.as_str());
            }
            actual.push_str(" } from ");
            vize_l0::js_string::push_js_string_literal(&mut actual, module.as_str());
            actual.push('\n');
        }
        let original = component.preamble();
        if original.get(..packet.preamble_imports_len) != Some(actual.as_str()) {
            return Err(invalid());
        }
        actual.push_str(
            original
                .get(packet.preamble_imports_len..)
                .ok_or_else(invalid)?,
        );
        preambles.push(std::borrow::Cow::Owned(actual.into_string()));
    }
    if next.next().is_some() {
        return Err(invalid());
    }
    Ok(merge_preambles(
        preambles.iter().map(|preamble| preamble.as_ref()),
    ))
}

/// Merge a sequence of per-component preambles into one deduplicated preamble.
///
/// Each VDOM preamble is a line-oriented block — typically a single
/// `import { name as _alias, … } from "vue"` statement (default JSX options emit
/// no hoists, but any extra lines are preserved verbatim). Concatenating several
/// components' preambles as-is would redeclare the same `_alias` bindings, which
/// is an ESM error, so this collapses every `import … from "<src>"` line into a
/// single import per source carrying the union of its specifiers in first-seen
/// order. Non-import lines (e.g. static hoists) are kept verbatim, deduplicated,
/// and appended after the merged imports.
pub(super) fn merge_preambles<'a>(preambles: impl Iterator<Item = &'a str>) -> String {
    // Imports grouped by source module, each preserving first-seen specifier
    // order; sources themselves preserve first-seen order via `import_sources`.
    let mut import_sources: Vec<&str> = Vec::new();
    let mut import_specifiers: Vec<Vec<&str>> = Vec::new();
    let mut seen_specifiers: FxHashSet<(&str, &str)> = FxHashSet::default();
    let mut extra_lines: Vec<&str> = Vec::new();
    let mut seen_extra: FxHashSet<&str> = FxHashSet::default();

    for preamble in preambles {
        for line in preamble.lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            match parse_named_import(trimmed) {
                Some((specifiers, source)) => {
                    let group = match import_sources.iter().position(|s| *s == source) {
                        Some(index) => index,
                        None => {
                            import_sources.push(source);
                            import_specifiers.push(Vec::new());
                            import_sources.len() - 1
                        }
                    };
                    for specifier in specifiers.split(',') {
                        let specifier = specifier.trim();
                        if specifier.is_empty() {
                            continue;
                        }
                        if seen_specifiers.insert((source, specifier))
                            && let Some(group) = import_specifiers.get_mut(group)
                        {
                            group.push(specifier);
                        }
                    }
                }
                None => {
                    if seen_extra.insert(trimmed) {
                        extra_lines.push(trimmed);
                    }
                }
            }
        }
    }

    let mut merged = String::default();
    for (source, specifiers) in import_sources.iter().zip(import_specifiers.iter()) {
        merged.push_str("import { ");
        for (i, specifier) in specifiers.iter().enumerate() {
            if i > 0 {
                merged.push_str(", ");
            }
            merged.push_str(specifier);
        }
        merged.push_str(" } from \"");
        merged.push_str(source);
        merged.push_str("\"\n");
    }
    for line in extra_lines {
        merged.push_str(line);
        merged.push('\n');
    }
    merged
}

/// Parse a `import { a as _a, b as _b } from "src"` line into its
/// specifier list (the text between the braces) and source module. Returns
/// `None` for any line that is not a brace-style named import (so it is kept
/// verbatim by [`merge_preambles`]).
fn parse_named_import(line: &str) -> Option<(&str, &str)> {
    let rest = line.strip_prefix("import")?;
    let open = rest.find('{')?;
    let close = rest.find('}')?;
    if close < open {
        return None;
    }
    let specifiers = rest.get(open + 1..close).unwrap_or_default();

    let after = rest.get(close + 1..).unwrap_or_default();
    let from = after.find("from")?;
    let quoted = after.get(from + "from".len()..).unwrap_or_default().trim();
    let bytes = quoted.as_bytes();
    let quote = *bytes.first()?;
    if quote != b'"' && quote != b'\'' {
        return None;
    }
    let inner = quoted.get(1..).unwrap_or_default();
    let end = inner.find(quote as char)?;
    Some((specifiers, inner.get(..end).unwrap_or_default()))
}

#[cfg(test)]
mod tests {
    use super::{merge_preambles, parse_named_import};

    #[test]
    fn actual_alias_packets_drive_assembly_and_missing_or_rebound_rows_fail() {
        use crate::{
            DomRuntimeImport, DomRuntimeSource, JsxComponent, JsxDomRuntimeImports, VdomComponent,
        };
        let preamble = "import { isVNode as _isVNode$1, createVNode as _createVNode$2 } from \"vue\"\nfunction _isSlot$1(s) { return s; }\n";
        let components = [JsxComponent::Vdom(VdomComponent {
            component_name: None,
            component_setup: None,
            mode: crate::JsxOutputMode::Vdom,
            code: "function render() {}".into(),
            preamble: preamble.into(),
            map: None,
            scoped_style: None,
        })];
        let imports_len = preamble.find('\n').unwrap() + 1;
        let packet = JsxDomRuntimeImports {
            root_index: 0,
            runtime: DomRuntimeSource::Module("vue".into()),
            imports: vec![
                DomRuntimeImport {
                    export: "isVNode",
                    alias: "_isVNode$1".into(),
                },
                DomRuntimeImport {
                    export: "createVNode",
                    alias: "_createVNode$2".into(),
                },
            ],
            preamble_imports_len: imports_len,
        };
        assert_eq!(
            super::merge_component_preambles(&components, &[packet.clone()]).unwrap(),
            preamble
        );
        for mutation in 0..5 {
            let mut invalid = packet.clone();
            match mutation {
                0 => {
                    invalid.imports.remove(0);
                }
                1 => invalid.root_index = 1,
                2 => invalid.imports[0].alias = "_guessed".into(),
                3 => invalid.preamble_imports_len -= 1,
                4 => invalid.runtime = DomRuntimeSource::Global("Vue".into()),
                _ => unreachable!(),
            }
            assert!(super::merge_component_preambles(&components, &[invalid]).is_err());
        }
        assert!(super::merge_component_preambles(&components, &[packet.clone(), packet]).is_err());
    }

    #[test]
    fn parses_named_import_specifiers_and_source() {
        assert_eq!(
            parse_named_import("import { a as _a, b as _b } from \"vue\""),
            Some((" a as _a, b as _b ", "vue"))
        );
        // Single-quoted source is accepted too.
        assert_eq!(
            parse_named_import("import { x } from 'vue'"),
            Some((" x ", "vue"))
        );
        // Non-imports and namespace/default imports are not brace-named imports.
        assert_eq!(parse_named_import("const _hoisted = 1"), None);
        assert_eq!(parse_named_import("import Foo from \"bar\""), None);
    }

    #[test]
    fn merge_preambles_dedups_overlapping_vue_imports() {
        // Two components importing overlapping helpers from "vue" must collapse to
        // one import with each binding declared exactly once (concatenating the
        // raw lines would redeclare `_createElementBlock`, an ESM error).
        let merged = merge_preambles(
            [
                "import { createElementBlock as _createElementBlock } from \"vue\"\n",
                "import { createElementBlock as _createElementBlock, toDisplayString as _toDisplayString } from \"vue\"\n",
            ]
            .into_iter(),
        );
        assert_eq!(
            merged,
            "import { createElementBlock as _createElementBlock, toDisplayString as _toDisplayString } from \"vue\"\n"
        );
    }

    #[test]
    fn merge_preambles_keeps_distinct_sources_and_hoists() {
        // Distinct sources each get their own import (first-seen order), and a
        // non-import hoist line is preserved verbatim after the imports.
        let merged = merge_preambles(
            [
                "import { a as _a } from \"vue\"\nconst _hoisted = 1\n",
                "import { b as _b } from \"other\"\n",
            ]
            .into_iter(),
        );
        assert_eq!(
            merged,
            "import { a as _a } from \"vue\"\nimport { b as _b } from \"other\"\nconst _hoisted = 1\n"
        );
    }
}
