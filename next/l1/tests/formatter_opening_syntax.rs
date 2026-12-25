use vize_ir_l1::markup::htmlish::lex::formatting::{Attribute, OpeningTag, visit_opening_tag};
use vize_shared_lib::cstr;

fn observe(source: &str, start: usize) -> (Option<OpeningTag<'_>>, Vec<Attribute<'_>>) {
    let mut attributes = Vec::new();
    let tag = visit_opening_tag(source, start, |attribute| attributes.push(attribute));
    (tag, attributes)
}

#[test]
fn original_names_and_values_borrow_the_exact_source_and_keep_order() {
    let source =
        "prefix<X.Component id=資料 :[keys.find(x=>x.id)].prop=\"value &amp; next\" enabled />tail";
    let (tag, attributes) = observe(source, 6);
    let end = source.len() - "tail".len();
    assert_eq!(
        tag,
        Some(OpeningTag {
            name: "X.Component",
            self_closing: true,
            end
        })
    );
    assert_eq!(source.get(end..), Some("tail"));
    assert_eq!(
        attributes,
        vec![
            Attribute {
                name: "id",
                value: Some("資料")
            },
            Attribute {
                name: ":[keys.find(x=>x.id)].prop",
                value: Some("value &amp; next")
            },
            Attribute {
                name: "enabled",
                value: None
            },
        ]
    );
    assert_eq!(
        tag.map(|tag| tag.name.as_ptr()),
        Some(source.as_ptr().wrapping_add(7))
    );
    for attribute in attributes {
        let name_start = source
            .find(attribute.name)
            .expect("original attribute name");
        assert_eq!(
            attribute.name.as_ptr(),
            source.as_ptr().wrapping_add(name_start)
        );
        if let Some(value) = attribute.value {
            let value_start = source.find(value).expect("original attribute value");
            assert_eq!(value.as_ptr(), source.as_ptr().wrapping_add(value_start));
        }
    }
}

#[test]
fn unquoted_slashes_remain_value_bytes_including_before_the_tag_end() {
    for (source, value, self_closing) in [
        ("<img src=/assets/logo.svg>tail", "/assets/logo.svg", false),
        ("<img src=logo.svg/>tail", "logo.svg/", false),
        ("<img src=logo.svg />tail", "logo.svg", true),
        ("<img src=//host/path/>tail", "//host/path/", false),
    ] {
        let (tag, attributes) = observe(source, 0);
        assert_eq!(
            tag,
            Some(OpeningTag {
                name: "img",
                self_closing,
                end: source.len() - "tail".len(),
            }),
            "{source}"
        );
        assert_eq!(
            attributes,
            vec![Attribute {
                name: "src",
                value: Some(value)
            }]
        );
    }
}

#[test]
fn missing_quotes_values_and_tag_tails_retain_the_formatter_recovery() {
    for (source, name, attributes) in [
        (
            "<9.Tag _flag",
            "9.Tag",
            vec![Attribute {
                name: "_flag",
                value: None,
            }],
        ),
        (
            "<X a='資料",
            "X",
            vec![Attribute {
                name: "a",
                value: Some("資料"),
            }],
        ),
        (
            "<X a=",
            "X",
            vec![Attribute {
                name: "a",
                value: Some(""),
            }],
        ),
        (
            "<X a= >",
            "X",
            vec![Attribute {
                name: "a",
                value: Some(""),
            }],
        ),
        (
            "<X = bad>",
            "X",
            vec![Attribute {
                name: "bad",
                value: None,
            }],
        ),
        (
            "<X\u{000c}a=b>",
            "X",
            vec![Attribute {
                name: "\u{000c}a",
                value: Some("b"),
            }],
        ),
    ] {
        let (tag, observed) = observe(source, 0);
        assert_eq!(
            tag,
            Some(OpeningTag {
                name,
                self_closing: false,
                end: source.len()
            }),
            "{source}"
        );
        assert_eq!(observed, attributes, "{source}");
    }
}

#[test]
fn dynamic_arguments_use_shared_vue_grammar_and_keep_unfinished_bytes() {
    for name in [
        ":[keys.find(x=>x.id)].prop",
        "v-on:[events['close']].stop",
        ":[broken[",
    ] {
        let source = cstr!("<X {name}");
        let (tag, attributes) = observe(&source, 0);
        assert_eq!(
            tag,
            Some(OpeningTag {
                name: "X",
                self_closing: false,
                end: source.len()
            })
        );
        assert_eq!(attributes, vec![Attribute { name, value: None }]);
    }
}

#[test]
fn unfinished_argument_keeps_the_existing_html_assignment_and_tag_boundary() {
    let source = "<X v-on:[event==='>'?'a':'b'].stop";
    let (tag, attributes) = observe(source, 0);
    assert_eq!(
        tag,
        Some(OpeningTag {
            name: "X",
            self_closing: false,
            end: 19
        })
    );
    assert_eq!(source.get(19..), Some("'?'a':'b'].stop"));
    assert_eq!(
        attributes,
        vec![Attribute {
            name: "v-on:[event",
            value: Some("=='")
        }]
    );
}

#[test]
fn non_opening_offsets_never_deliver_attributes() {
    for (source, start) in [
        ("", 0),
        ("<>", 0),
        ("</div a=b>", 0),
        ("<資料 a=b>", 0),
        ("<X a=b>", 1),
        ("<X a=b>", usize::MAX),
    ] {
        let (tag, attributes) = observe(source, start);
        assert_eq!(tag, None, "{source} at {start}");
        assert_eq!(attributes, [], "{source} at {start}");
    }
}
