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
        || !content.value.contains("NoInfer<$ComponentInstance>")
        || authored.contains("NoInfer")
        || authored.contains("$ComponentInstance")
        || !generated()
    {
        return;
    }
    if let Some(value) = signature(&content.value) {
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

fn signature(value: &str) -> Option<String> {
    const FENCE: &str = "```typescript\n";
    const WRAPPER: &str = "NoInfer<$ComponentInstance>";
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
        } else if bytes
            .get(offset..)
            .is_some_and(|tail| tail.starts_with(WRAPPER.as_bytes()))
            && offset
                .checked_sub(1)
                .and_then(|index| bytes.get(index))
                .is_none_or(|byte| !is_identifier_or_member(*byte))
        {
            ranges.push(offset..offset + WRAPPER.len());
            offset += WRAPPER.len() - 1;
        }
        offset += 1;
    }
    if ranges.is_empty() {
        return None;
    }
    let mut result = String::with_capacity(value.len());
    result.push_str(FENCE);
    let mut start = 0;
    for range in ranges {
        result.push_str(code.get(start..range.start)?);
        result.push_str("$ComponentInstance");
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
