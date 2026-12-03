use vize_l0::{String, cstr};
use vize_l1::container::vue::boundary::{CompatBlockLocation, split_blocks};

#[derive(Debug, PartialEq, Eq)]
struct Block {
    tag: String,
    attrs: std::vec::Vec<(String, String)>,
    content: String,
    location: CompatBlockLocation,
}

fn blocks(source: &str) -> Result<std::vec::Vec<Block>, &'static str> {
    let mut blocks = std::vec::Vec::new();
    let mut visitor_error = None;
    split_blocks(source, |block| {
        let Ok(tag) = core::str::from_utf8(block.tag_name) else {
            visitor_error = Some("compatibility block tag is not valid UTF-8");
            return false;
        };
        let mut attrs: std::vec::Vec<_> = block
            .attrs
            .into_iter()
            .map(|(key, value)| (String::from(key.as_ref()), String::from(value.as_ref())))
            .collect();
        attrs.sort_unstable();
        blocks.push(Block {
            tag: String::from(tag),
            attrs,
            content: String::from(block.content.as_ref()),
            location: block.location,
        });
        true
    })
    .map_err(|error| error.code)?;
    if let Some(error) = visitor_error {
        return Err(error);
    }
    Ok(blocks)
}

#[test]
fn form_feed_separates_sfc_attributes_without_changing_locations() {
    let source = "\u{c}<template\u{c}lang\u{c}=\u{c}\"html\"\u{c}>\n<p />\n</template>\u{c}<script\u{c}setup\u{c}lang=ts\u{c}>const n = 1;</script>\u{c}<style\u{c}scoped\u{c}lang=css\u{c}>.x{}</style>";
    let actual = blocks(source).expect("form-feed-separated SFC fixture must split");
    assert_eq!(
        actual,
        blocks(&source.replace('\u{c}', " ")).expect("space-separated SFC fixture must split")
    );
    assert_eq!(
        actual
            .iter()
            .map(|block| (
                block.tag.as_str(),
                block
                    .attrs
                    .iter()
                    .map(|(key, value)| (key.as_str(), value.as_str()))
                    .collect::<std::vec::Vec<_>>(),
                block.content.as_str()
            ))
            .collect::<std::vec::Vec<_>>(),
        [
            ("template", vec![("lang", "html")], "\n<p />\n"),
            (
                "script",
                vec![("lang", "ts"), ("setup", "")],
                "const n = 1;"
            ),
            ("style", vec![("lang", "css"), ("scoped", "")], ".x{}"),
        ]
    );
}

#[test]
fn form_feed_in_quoted_values_is_preserved() {
    let source = "<docs title=\"a\u{c}b\"\u{c}other=next\u{c}>body</docs>";
    let actual = blocks(source).expect("quoted form-feed SFC fixture must split");
    assert_eq!(
        actual[0].attrs,
        [
            (String::from("other"), String::from("next")),
            (String::from("title"), String::from("a\u{c}b"))
        ]
    );
    assert_eq!(actual[0].content, "body");
}

#[test]
fn form_feed_marks_nested_template_and_raw_text_boundaries() {
    for content in [
        "<template\u{c}><p /></template><i />",
        "<script\u{c}>const text = '</template>';</script><i />",
        "<style\u{c}>.x::before { content: '</template>' }</style><i />",
        "<textarea\u{c}></template></textarea><i />",
        "<title\u{c}></template></title><i />",
        "<template /\u{c}><i />",
    ] {
        let source = cstr!("<template>{content}</template><script>after()</script>");
        let actual = blocks(&source).expect("nested and raw-text form-feed SFC fixture must split");
        assert_eq!(
            actual
                .iter()
                .map(|block| (block.tag.as_str(), block.content.as_str()))
                .collect::<std::vec::Vec<_>>(),
            [("template", content), ("script", "after()")],
            "{source}"
        );
    }
}

#[test]
fn form_feed_closing_tags_preserve_compatibility_parser_errors() {
    for tag in ["script", "template", "style", "docs"] {
        let source = cstr!("<{tag}>body</{tag}\u{c}>");
        let mut visits = 0;
        let error = split_blocks(&source, |_| {
            visits += 1;
            true
        })
        .unwrap_err();
        assert_eq!(visits, 0);
        assert_eq!(error.code, "MALFORMED_BLOCK");
        assert_eq!(
            error.message,
            cstr!("Malformed <{tag}> block: the closing tag is missing.")
        );
        assert_eq!(error.location.tag_start, 0);
        assert_eq!(error.location.end, source.len());
    }
}
