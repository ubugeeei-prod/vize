//! Original selected templates format substitutions while preserving quasi data.

use super::{format, operands, preservation::assert_preserved, selected};
use oxc_ast::ast::Expression;
use vize_formatter::native_doc::{LineEnding, PrintOptions, native_template_document, print};
use vize_shared_lib::Allocator;

#[test]
fn complete_selected_template_outputs_keep_raw_text_entities_and_original_substitution_trees() {
    for (content, body) in [
        ("``", "``"),
        (r"`日本\`\${raw}\uD800`", r"`日本\`\${raw}\uD800`"),
        ("`$&#123; a }$&#123; b }`", "`$&#123;a}$&#123;b}`"),
        ("`a$&#123;b+c}d`", "`a$&#123;b + c}d`"),
        (
            "&#96;a&#36;{&#96;b&#36;{c+d}e&#96;}f&#96;",
            "&#96;a&#36;{&#96;b&#36;{c + d}e&#96;}f&#96;",
        ),
        (
            "&#96;a&#36;&#123;b&#43;c&#125;d&#96;",
            "&#96;a&#36;&#123;b &#43; c&#125;d&#96;",
        ),
        (
            "`a$&#123;&#47;*before*&#47;b/*after*/}z`",
            "`a$&#123;&#47;*before*&#47;b/*after*/}z`",
        ),
    ] {
        for script in ["", "<script setup lang=ts>let a=1</script>"] {
            let source = format!(
                "<!--前--><template><!--keep--><p>{{{{{content}}}}}</p></template>{script}"
            );
            let options = PrintOptions {
                width: 200,
                ..Default::default()
            };
            let output = format(&source, options);
            assert_eq!(output, format!("<!--keep--><p>{{{{ {body} }}}}</p>"));
            let replay = format!("<template>{output}</template>{script}");
            assert_eq!(format(&replay, options), output);
        }
        assert_preserved(content);
    }
}

#[test]
fn selected_template_documents_borrow_original_quasis_expressions_and_entity_map_at_every_width() {
    let arena = Allocator::default();
    let source = "<!--前--><template><p>{{&#96;日本&#36;{a+b}z&#96;}}</p></template>";
    let owner = selected(&arena, source);
    let original = operands(&owner);
    let operand = &original[0];
    let syntax = operand.syntax();
    let Expression::TemplateLiteral(template) = syntax.expression().unwrap() else {
        panic!("original TemplateLiteral")
    };
    let quasis = template.quasis.as_ptr();
    let children = template.expressions.as_ptr();
    let map = syntax.source().decode_map().unwrap().segments().as_ptr();
    let refs = original.iter().collect::<std::vec::Vec<_>>();
    let document = native_template_document(&owner, &refs, &arena).unwrap();
    for width in [0, 1, 7, 80, 200] {
        for line_ending in [LineEnding::Lf, LineEnding::CrLf] {
            let options = PrintOptions {
                width,
                line_ending,
                ..Default::default()
            };
            let newline = if line_ending == LineEnding::Lf {
                "\n"
            } else {
                "\r\n"
            };
            let expected = if width < 80 {
                format!(
                    "<p>{{{{{newline}    &#96;日本&#36;{{a +{newline}      b}}z&#96;{newline}  }}}}</p>"
                )
            } else {
                "<p>{{ &#96;日本&#36;{a + b}z&#96; }}</p>".to_owned()
            };
            assert_eq!(print(document.document(), &options), expected);
            assert!(core::ptr::eq(document.original(), &owner));
            assert!(core::ptr::eq(document.operands(), refs.as_slice()));
            assert!(core::ptr::eq(
                *document.operands().first().unwrap(),
                operand
            ));
            assert_eq!(template.quasis.as_ptr(), quasis);
            assert_eq!(template.expressions.as_ptr(), children);
            assert_eq!(
                syntax.source().decode_map().unwrap().segments().as_ptr(),
                map
            );
        }
    }
}

#[test]
fn formerly_refused_template_array_object_bigint_and_sequence_children_keep_complete_outputs() {
    for (content, expected) in [
        ("/*原*/ [a,`x`]", "/*原*/ [ a, `x` ]"),
        ("/*原*/ 1n,`x` ", "/*原*/ 1n, `x`"),
        ("/*keep*/ {a:`x`} ", "/*keep*/ { a: `x` }"),
        ("/*原*/ a,`x`", "/*原*/ a, `x`"),
    ] {
        let source = format!("<template><p>{{{{{content}}}}}</p></template>");
        assert_eq!(
            format(
                &source,
                PrintOptions {
                    width: 200,
                    ..Default::default()
                }
            ),
            format!("<p>{{{{ {expected} }}}}</p>")
        );
        assert_preserved(content);
    }
}
