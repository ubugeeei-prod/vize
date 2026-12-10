//! Hide the generated inference barrier while retaining authored hover types.

use vize_canon::{LspHover, LspHoverContents};
mod ownership;
pub(in crate::ide::hover) use ownership::at_context;

pub(in crate::ide::hover) fn present(
    hover: &mut LspHover,
    authored: &str,
    generated: impl FnOnce() -> bool,
) {
    let LspHoverContents::Markup(content) = &mut hover.contents else {
        return;
    };
    if content.kind != "markdown"
        || !content.value.contains(WRAPPER_OPEN)
        || authored.contains("NoInfer")
        || !generated()
    {
        return;
    }
    if let Some(value) = signature(&content.value, authored) {
        content.value = value;
    }
}

pub(in crate::ide::hover) fn has_generated_return(code: &str) -> bool {
    code.lines().any(|line| {
        line.starts_with("type $ComponentConstructor = new <$AuthoredProps = unknown, $JsxProps = unknown, $JsxSource = unknown>(props?: ")
            && line.contains(
                ", ...args: any[]) => NoInfer<($IsAny<$AuthoredProps> extends true ? true : ",
            )
    })
}

const WRAPPER_OPEN: &str = "NoInfer<";

/// The generated instance alias `NoInfer<…>` wraps at `tail`, with the
/// wrapper's length: the projection names it after the component's file
/// (`ChildInstance`, `ChildVueInstance_`), or `$ComponentInstance` without
/// one. The caller has already proved the constructor return generated; an
/// authored `$ComponentInstance` stays wrapped. A file-named alias may share
/// its spelling with an authored `type ChildInstance = InstanceType<…>`,
/// which names the same instance.
fn generated_instance<'a>(tail: &'a [u8], authored: &str) -> Option<(&'a str, usize)> {
    let inner = tail.strip_prefix(WRAPPER_OPEN.as_bytes())?;
    let length = inner
        .iter()
        .position(|byte| !(byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'$')))?;
    let (name, rest) = inner.split_at(length);
    if rest.first() != Some(&b'>') {
        return None;
    }
    let name = core::str::from_utf8(name).ok()?;
    let generated = name == "$ComponentInstance"
        || (name.starts_with(|first: char| first.is_ascii_uppercase())
            && !name.contains('$')
            && name.trim_end_matches('_').ends_with("Instance"));
    let authored_generated_spelling = name == "$ComponentInstance" && authored.contains(name);
    (generated && !authored_generated_spelling).then_some((name, WRAPPER_OPEN.len() + length + 1))
}

fn signature(value: &str, authored: &str) -> Option<String> {
    const FENCE: &str = "```typescript\n";
    let (code, documentation) = value.strip_prefix(FENCE)?.split_once("\n```")?;
    let bytes = code.as_bytes();
    let mut ranges = Vec::new();
    let mut offset = 0;
    let mut quote = None;
    let mut escaped = false;
    let mut comment = None;
    while offset < bytes.len() {
        let Some(&byte) = bytes.get(offset) else {
            break;
        };
        if let Some(delimiter) = quote {
            if escaped {
                escaped = false;
            } else if byte == b'\\' {
                escaped = true;
            } else if byte == delimiter {
                quote = None;
            }
        } else if let Some(block) = comment {
            if block && bytes.get(offset..offset + 2) == Some(b"*/") {
                comment = None;
                offset += 1;
            } else if !block && byte == b'\n' {
                comment = None;
            }
        } else if matches!(byte, b'\'' | b'"' | b'`') {
            quote = Some(byte);
        } else if bytes.get(offset..offset + 2) == Some(b"//") {
            comment = Some(false);
            offset += 1;
        } else if bytes.get(offset..offset + 2) == Some(b"/*") {
            comment = Some(true);
            offset += 1;
        } else if let Some((name, length)) = bytes
            .get(offset..)
            .and_then(|tail| generated_instance(tail, authored))
            && offset
                .checked_sub(1)
                .and_then(|index| bytes.get(index))
                .is_none_or(|byte| !is_identifier_or_member(*byte))
        {
            ranges.push((offset..offset + length, name));
            offset += length - 1;
        }
        offset += 1;
    }
    if ranges.is_empty() {
        return None;
    }
    let mut result = String::with_capacity(value.len());
    result.push_str(FENCE);
    let mut start = 0;
    for (range, name) in ranges {
        result.push_str(code.get(start..range.start)?);
        result.push_str(name);
        start = range.end;
    }
    result.push_str(code.get(start..)?);
    result.push_str("\n```");
    result.push_str(documentation);
    Some(result)
}

fn is_identifier_or_member(byte: u8) -> bool {
    byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'$' | b'.') || !byte.is_ascii()
}

#[cfg(test)]
mod tests {
    use super::*;
    use vize_canon::LspMarkupContent;

    fn hover(value: &str) -> LspHover {
        LspHover {
            contents: LspHoverContents::Markup(LspMarkupContent {
                kind: "markdown".into(),
                value: value.into(),
            }),
            range: None,
        }
    }

    fn value(hover: LspHover) -> String {
        let content = match hover.contents {
            LspHoverContents::Markup(content) => Some(content),
            _ => None,
        };
        content.expect("hover fixture must contain markup").value
    }

    #[test]
    fn generated_barrier_is_hidden_only_in_the_complete_typescript_signature() {
        let raw = "```typescript\nconst 雪: Readonly<ShallowRef<NoInfer<$ComponentInstance> | null>>\n```\n\nKeep NoInfer<$ComponentInstance> in documentation.";
        let mut result = hover(raw);
        present(&mut result, "const child = useTemplateRef('child')", || {
            true
        });
        assert_eq!(
            value(result),
            "```typescript\nconst 雪: Readonly<ShallowRef<$ComponentInstance | null>>\n```\n\nKeep NoInfer<$ComponentInstance> in documentation."
        );
    }

    #[test]
    fn a_file_named_instance_loses_its_barrier_too() {
        let raw =
            "```typescript\nconst child: Readonly<ShallowRef<NoInfer<ChildInstance> | null>>\n```";
        let mut result = hover(raw);
        present(&mut result, "const child = useTemplateRef('child')", || {
            true
        });
        assert_eq!(
            value(result),
            "```typescript\nconst child: Readonly<ShallowRef<ChildInstance | null>>\n```"
        );
        for raw in [
            "```typescript\nconst value: NoInfer<Child>\n```",
            "```typescript\nconst value: NoInfer<childInstance>\n```",
            "```typescript\nconst value: NoInfer<ChildInstance<T>>\n```",
        ] {
            let mut result = hover(raw);
            present(&mut result, "const value = 1", || true);
            assert_eq!(value(result), raw);
        }
        let mut result = hover("```typescript\nconst value: NoInfer<ChildInstance>\n```");
        present(
            &mut result,
            "type ChildInstance = InstanceType<typeof Child>",
            || true,
        );
        assert_eq!(
            value(result),
            "```typescript\nconst value: ChildInstance\n```"
        );
    }

    #[test]
    fn authored_intrinsics_helpers_literals_comments_and_other_types_stay_exact() {
        let raw = "```typescript\nconst value: NoInfer<$ComponentInstance>\n```";
        for authored in ["type NoInfer<T> = T", "type $ComponentInstance = Authored"] {
            let mut result = hover(raw);
            present(&mut result, authored, || true);
            assert_eq!(value(result), raw);
        }
        let mut result = hover(raw);
        present(&mut result, "const value = 1", || false);
        assert_eq!(value(result), raw);
        for raw in [
            "```typescript\nconst value: NoInfer<Authored>\n```",
            "```typescript\nconst value: ns.NoInfer<$ComponentInstance>\n```",
            "```typescript\nconst value: 'NoInfer<$ComponentInstance>'\n```",
            "```typescript\nconst value: `NoInfer<$ComponentInstance>`\n```",
            "```typescript\nconst value: AuthoredNoInfer<$ComponentInstance>\n```",
            "```typescript\n/* NoInfer<$ComponentInstance> */ const value: number\n```",
            "NoInfer<$ComponentInstance>",
        ] {
            let mut result = hover(raw);
            present(&mut result, "const value = 1", || true);
            assert_eq!(value(result), raw);
        }
    }
}
