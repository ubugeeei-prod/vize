use super::markers::BlockMarkers;

const REF_FACTORY_NAMES: &[&str] = &[
    "ref",
    "computed",
    "shallowRef",
    "toRef",
    "customRef",
    "defineModel",
    "useTemplateRef",
];

/// Whether the block `markers` searches may use a ref itself as an operand.
pub(super) fn may_contain_ref_operand(markers: &BlockMarkers<'_>) -> bool {
    if !REF_FACTORY_NAMES
        .iter()
        .any(|factory| markers.contains(factory.as_bytes()))
    {
        return false;
    }
    let source = markers.source();
    if !source.is_ascii() {
        return true;
    }

    // The operand scan below only looks at the names `RefFactories` proves are
    // refs, so it may skip a block only when that list is complete: every
    // factory call site is a plain `name = factory(...)` declaration and no
    // factory is reachable under another name.
    let factories = RefFactories::scan(source);
    if factories.bindings.is_empty()
        || factories.aliased
        || factories.call_sites > factories.bindings.len()
        || markers.contains(b"* as")
    {
        return true;
    }

    // `emit('event', value)` is an ordinary call to the byte prefilter, but a
    // captured `defineEmits()` binding makes every payload argument a value
    // position. Keep these blocks so the AST rule can resolve both bindings.
    if markers.contains(b"defineEmits") {
        return true;
    }

    identifiers(source).any(|(start, name)| {
        factories.bindings.contains(&name)
            && occurrence_may_be_ref_operand(source, start, start + name.len())
    })
}

/// Every whole ASCII identifier (or number) with its start offset.
fn identifiers(source: &str) -> impl Iterator<Item = (usize, &str)> {
    let bytes = source.as_bytes();
    let mut index = 0;
    std::iter::from_fn(move || {
        while !is_ascii_identifier_continue(*bytes.get(index)?) {
            index += 1;
        }
        let start = index;
        while bytes
            .get(index)
            .copied()
            .is_some_and(is_ascii_identifier_continue)
        {
            index += 1;
        }
        Some((start, source.get(start..index)?))
    })
}

/// What one pass over a block's identifiers says about its ref factories.
#[derive(Default)]
struct RefFactories<'s> {
    /// The names of plain `name = factory(...)` declarations.
    bindings: Vec<&'s str>,
    /// Occurrences of `factory(` / `factory<` as a whole identifier, including
    /// member calls such as `Vue.ref(`. Each one may create a ref.
    call_sites: usize,
    /// Whether some factory is renamed (`import { ref as vueRef }`), so its
    /// calls are invisible to the name-based scan.
    aliased: bool,
}

impl<'s> RefFactories<'s> {
    fn scan(source: &'s str) -> Self {
        let mut found = Self::default();
        for (start, name) in identifiers(source) {
            if !REF_FACTORY_NAMES.contains(&name) {
                continue;
            }
            let rest = source.get(start + name.len()..).unwrap_or_default();
            let trimmed = rest.trim_start();
            if matches!(trimmed.as_bytes().first(), Some(b'(' | b'<')) {
                found.call_sites += 1;
                if let Some(name) = declared_name(source, start) {
                    found.bindings.push(name);
                }
            }
            found.aliased |= trimmed.len() < rest.len()
                && trimmed.strip_prefix("as").is_some_and(|after| {
                    after
                        .as_bytes()
                        .first()
                        .is_some_and(u8::is_ascii_whitespace)
                });
        }
        found
    }
}

/// The name in `name = factory(...)`, for a factory that starts at `start`.
fn declared_name(source: &str, start: usize) -> Option<&str> {
    let before = source.get(..start)?.trim_end();
    let equals = before.len().checked_sub(1)?;
    if !before.ends_with('=') || is_equality_or_arrow(source.as_bytes(), equals) {
        return None;
    }
    identifier_before_assignment(source, equals)
}

fn is_equality_or_arrow(bytes: &[u8], index: usize) -> bool {
    matches!(
        bytes.get(index.wrapping_sub(1)),
        Some(b'!' | b'=' | b'<' | b'>')
    ) || matches!(bytes.get(index + 1), Some(b'=' | b'>'))
}

fn identifier_before_assignment(source: &str, equals_index: usize) -> Option<&str> {
    let bytes = source.as_bytes();
    let mut end = equals_index;
    while end > 0 && bytes.get(end - 1).is_some_and(u8::is_ascii_whitespace) {
        end -= 1;
    }
    let mut start = end;
    while start > 0
        && bytes
            .get(start - 1)
            .copied()
            .is_some_and(is_ascii_identifier_continue)
    {
        start -= 1;
    }
    source.get(start..end).filter(|name| !name.is_empty())
}

/// Whether the occurrence of a ref's name at `start..end` may read the ref
/// itself as an operand.
fn occurrence_may_be_ref_operand(source: &str, start: usize, end: usize) -> bool {
    !occurrence_is_ref_initializer(source, start, end)
        && !next_non_ws_is_value(source, end)
        && !next_non_ws_is_object_key(source, end)
        && !occurrence_is_obviously_passed_ref(source, start, end)
}

fn occurrence_is_ref_initializer(source: &str, start: usize, end: usize) -> bool {
    let before = source.get(..start).unwrap_or_default().trim_end();
    let after = source.get(end..).unwrap_or_default().trim_start();
    after.starts_with('=')
        && (before.ends_with("const") || before.ends_with("let") || before.ends_with("var"))
}

fn next_non_ws_is_value(source: &str, end: usize) -> bool {
    source
        .get(end..)
        .unwrap_or_default()
        .trim_start()
        .starts_with(".value")
}

fn next_non_ws_is_object_key(source: &str, end: usize) -> bool {
    source
        .get(end..)
        .unwrap_or_default()
        .trim_start()
        .starts_with(':')
}

/// An occurrence passed as a whole value to a call, `f(name)` or `f(a, name)`.
/// Only the previous non-whitespace byte decides: `(` of a plain call or a `,`
/// argument separator. Anything else before a `)` or `,` (`=== name)`,
/// `2 * name)`, `typeof name,`) is an operand position.
fn occurrence_is_obviously_passed_ref(source: &str, start: usize, end: usize) -> bool {
    let before = source.get(..start).unwrap_or_default().trim_end();
    let after = source.get(end..).unwrap_or_default().trim_start();
    if !matches!(after.as_bytes().first(), Some(b')' | b',')) {
        return false;
    }
    match before.as_bytes().last() {
        Some(b'(') => paren_starts_plain_call(before),
        Some(b',') => true,
        _ => false,
    }
}

fn paren_starts_plain_call(before: &str) -> bool {
    let without_paren = before.trim_end_matches('(').trim_end();
    let Some((start, _)) = without_paren
        .char_indices()
        .rev()
        .find(|(_, ch)| !ch.is_ascii_alphanumeric() && *ch != '_' && *ch != '$')
    else {
        return !is_control_keyword(without_paren);
    };
    let callee = without_paren.get(start + 1..).unwrap_or_default().trim();
    !callee.is_empty() && !is_control_keyword(callee)
}

fn is_control_keyword(value: &str) -> bool {
    matches!(
        value,
        "if" | "while"
            | "for"
            | "switch"
            | "typeof"
            | "void"
            | "delete"
            | "in"
            | "instanceof"
            | "case"
    )
}

fn is_ascii_identifier_continue(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'$'
}

#[cfg(test)]
mod tests {
    use super::super::markers::BlockMarkers;

    fn source_may_contain_ref_operand(source: &str) -> bool {
        super::may_contain_ref_operand(&BlockMarkers::new(source))
    }

    #[test]
    fn skips_value_only_refs() {
        let source = "const count = ref(0)\ncount.value++\nwatch(count, () => {})";
        assert!(!source_may_contain_ref_operand(source));
    }

    #[test]
    fn keeps_operand_shapes() {
        for source in [
            "let count = ref(0)\ncount++",
            "let count = ref(0)\n--count",
            "const count = ref(0)\ncount + 1",
            "const count = ref(0)\nconst x = 1 + count",
            "const flag = ref(false)\nif (flag) {}",
            "const flag = ref(false)\nwhile (flag) {}",
            "const flag = ref(false)\nconst x = flag ? 1 : 2",
        ] {
            assert!(source_may_contain_ref_operand(source), "{source}");
        }
    }

    #[test]
    fn keeps_unicode_identifier_shapes_conservative() {
        assert!(source_may_contain_ref_operand("const 値 = ref(0)\n値++"));
    }

    #[test]
    fn keeps_template_literal_interpolation_operands() {
        assert!(source_may_contain_ref_operand(
            "const count = ref(0)\nconst text = `${count}`"
        ));
    }

    #[test]
    fn keeps_define_emits_payloads() {
        assert!(source_may_contain_ref_operand(
            "const emit = defineEmits(['change'])\nconst active = computed(() => true)\nemit('change', active)"
        ));
    }

    #[test]
    fn keeps_operands_before_a_closing_paren_or_comma() {
        for source in [
            "const root = useTemplateRef('container')\nif (event.target === root) {}",
            "const count = ref(1)\nconst double = computed(() => (2 * count))",
            "const el = useTemplateRef('el')\nlog(typeof el, 1)",
            "const el = useTemplateRef('el')\nlog(typeof(el))",
            "const flag = ref(false)\nlog(!flag)",
        ] {
            assert!(source_may_contain_ref_operand(source), "{source}");
        }
    }

    #[test]
    fn skips_refs_passed_as_call_arguments() {
        for source in [
            "const count = ref(0)\nwatch(count, () => {})",
            "const count = ref(0)\nconst total = ref(0)\nsync(total, count)\ntotal.value++",
        ] {
            assert!(!source_may_contain_ref_operand(source), "{source}");
        }
    }

    #[test]
    fn keeps_blocks_whose_ref_bindings_the_scan_cannot_list() {
        for source in [
            "import { ref, useTemplateRef as utr } from 'vue'\nconst count = ref(0)\ncount.value++\nconst el = utr('el')\nif (el) {}",
            "import * as Vue from 'vue'\nimport { ref } from 'vue'\nconst count = ref(0)\ncount.value++\nconst el = Vue.useTemplateRef('el')\nif (el) {}",
            "const count = ref(0)\ncount.value++\nconst el: Readonly<ShallowRef<HTMLInputElement | null>> = useTemplateRef('el')\nif (el) {}",
            "const count = ref(0)\ncount.value++\nconst el = (useTemplateRef<HTMLInputElement>('el'))\nif (el) {}",
        ] {
            assert!(source_may_contain_ref_operand(source), "{source}");
        }
    }

    #[test]
    fn keeps_define_model_and_template_ref_operands() {
        for source in [
            "const open = defineModel('open')\nconst label = open ? 'open' : 'closed'",
            "const input = useTemplateRef('input')\nif (!input) console.log('missing')",
            "const count = ref(0)\nconst open = defineModel('open')\ncount.value++\nconst label = open ? 'open' : 'closed'",
        ] {
            assert!(source_may_contain_ref_operand(source), "{source}");
        }
    }
}
