#![cfg(feature = "original-preprocessor-products")]
#![expect(clippy::unwrap_used, reason = "fixed original-source contract rows")]

use vize_atelier_sfc::{
    NativeSfcCompileOptions,
    preprocessor::{LiteralStyleRefusal, PreprocessorProducts},
};
use vize_l0::{Allocator, SourceRoot};
use vize_l1::{container::vue::Vue, css::lang::StyleLanguage};
use vize_l4::module::ScopeId;

const BRACED: &str = ".card { padding: 2px; &.active { margin: 0 4px; } .child { opacity: 1; } }\n.final { width: 5px; }";
const SASS: &str = ".card\n  padding: 2px\n  &.active\n    margin: 0 4px\n  .child\n    opacity: 1\n.final\n  width: 5px\n";
const STYLUS: &str = ".card\n  padding 2px\n  &.active\n    margin 0 4px\n  .child\n    opacity 1\n.final\n  width 5px\n";
const EXPECTED: &str = ".card {\n  padding: 2px;\n}\n.card.active {\n  margin: 0 4px;\n}\n.card .child {\n  opacity: 1;\n}\n\n.final {\n  width: 5px;\n}";
const SCOPED: &str = ".card[data-v-literal] {\n  padding: 2px;\n}\n.card.active[data-v-literal] {\n  margin: 0 4px;\n}\n.card .child[data-v-literal] {\n  opacity: 1;\n}\n\n.final[data-v-literal] {\n  width: 5px;\n}";

#[test]
fn all_four_dialects_share_ordered_neutral_rules_and_original_source_links() {
    for (lang, language, body) in [
        ("scss", StyleLanguage::Scss, BRACED),
        ("SCSS", StyleLanguage::Scss, BRACED),
        ("sass", StyleLanguage::Sass, SASS),
        ("Sass", StyleLanguage::Sass, SASS),
        ("less", StyleLanguage::Less, BRACED),
        ("LESS", StyleLanguage::Less, BRACED),
        ("stylus", StyleLanguage::Stylus, STYLUS),
        ("styl", StyleLanguage::Stylus, STYLUS),
        ("STYL", StyleLanguage::Stylus, BRACED),
    ] {
        let source = format!("<!-- 雪😀 -->\r\n<style lang='{lang}'>\r\n{body}</style>");
        let arena = Allocator::default();
        let descriptor = Vue.observe_descriptor(
            &arena,
            &source,
            NativeSfcCompileOptions::default().descriptor,
        );
        let style = descriptor
            .admitted_styles()
            .unwrap()
            .styles()
            .next()
            .unwrap();
        let mut visits = 0;
        let (products, nodes) = PreprocessorProducts::from_style_with(style, |structure| {
            visits += 1;
            assert_eq!(structure.language(), language);
            structure.sheet().nodes().len()
        })
        .unwrap();
        assert_eq!(visits, 1, "{lang}");
        assert_eq!(products.observation().structure().nodes().len(), nodes);
        assert_eq!(products.language(), language);
        assert_eq!(
            products.program().unwrap().block().span(),
            products.block().span()
        );
        assert_eq!(products.css().unwrap(), EXPECTED, "{lang}");
        let classes = products.classes().unwrap();
        assert!(classes.is_complete(), "{lang}");
        assert_eq!(
            classes
                .names()
                .iter()
                .map(|name| name.as_str())
                .collect::<Vec<_>>(),
            ["active", "card", "child", "final"],
            "{lang}"
        );
        let mapped = products.document(None, false, true).unwrap();
        let plain = products.document(None, false, false).unwrap();
        assert_eq!(plain.as_str(), EXPECTED, "{lang}");
        assert_eq!(mapped.as_str(), EXPECTED, "{lang}");
        assert!(plain.links().is_empty(), "{lang}");
        let links: Vec<_> = mapped
            .links()
            .iter()
            .map(|link| {
                assert!(products.block().contains_block_span(link.authored));
                (
                    link.generated.slice(mapped.as_str()),
                    link.authored.slice(&source),
                )
            })
            .collect();
        assert_eq!(
            links,
            [
                (".card", ".card"),
                ("padding", "padding"),
                ("2px", "2px"),
                (".card.active", "&.active"),
                ("margin", "margin"),
                ("0 4px", "0 4px"),
                (".card .child", ".child"),
                ("opacity", "opacity"),
                ("1", "1"),
                (".final", ".final"),
                ("width", "width"),
                ("5px", "5px"),
            ],
            "{lang}"
        );
        let map: serde_json::Value =
            serde_json::from_str(&mapped.source_map("Original.vue", &source)).unwrap();
        assert_eq!(map["sourcesContent"], serde_json::json!([source]));
        let scoped = products
            .document(Some(ScopeId::new("data-v-literal").unwrap()), false, true)
            .unwrap();
        assert_eq!(scoped.as_str(), SCOPED, "{lang}");
        let trimmed = products
            .document(Some(ScopeId::new("data-v-literal").unwrap()), true, false)
            .unwrap();
        assert_eq!(
            trimmed.as_str(),
            SCOPED.replace("}\n\n.final", "}\n.final"),
            "{lang}"
        );
    }
}

#[test]
fn literal_class_proof_includes_empty_rules_and_keeps_original_source_and_order() {
    let body = ".empty {} .card { &__title {} .child { width: 2px; } }";
    let source = format!(
        "<!-- 雪😀 -->\r\n<style lang='styl'>{body}</style>\r\n<style lang='styl'>{body}</style>"
    );
    let foreign_source = source.clone();
    let arena = Allocator::default();
    let descriptor = Vue.observe_descriptor(
        &arena,
        &source,
        NativeSfcCompileOptions::default().descriptor,
    );
    let mut styles = descriptor.admitted_styles().unwrap().styles();
    let style = styles.next().unwrap();
    let sibling = styles.next().unwrap();
    assert!(styles.next().is_none());
    let foreign_arena = Allocator::default();
    let foreign_descriptor = Vue.observe_descriptor(
        &foreign_arena,
        &foreign_source,
        NativeSfcCompileOptions::default().descriptor,
    );
    let foreign = foreign_descriptor
        .admitted_styles()
        .unwrap()
        .styles()
        .next()
        .unwrap();
    let products = PreprocessorProducts::from_style(style).unwrap();
    assert_eq!(products.program().unwrap().runs().len(), 1);
    let proof = products.literal_classes().unwrap();
    assert!(proof.is_for_style(style));
    assert!(!proof.is_for_style(sibling));
    assert!(!proof.is_for_style(foreign));
    assert_eq!(proof.block(), style.block());
    assert_eq!(proof.container_index(), style.container_index());
    assert_eq!(
        proof
            .names()
            .iter()
            .map(|name| name.as_str())
            .collect::<Vec<_>>(),
        ["card", "card__title", "child", "empty"]
    );
    assert!(products.classes().unwrap().is_complete());
    let original = products.observation().authored_classes().unwrap();
    assert!(!original.is_complete());
    assert_eq!(proof.names(), original.names());
    // Even an authentic block passed without its StyleView grants no proof.
    let detached = PreprocessorProducts::read(StyleLanguage::Stylus, style.block()).unwrap();
    assert_eq!(detached.css(), products.css());
    assert!(detached.literal_classes().is_none());
    assert!(!detached.classes().unwrap().is_complete());
    let lowered = StyleLanguage::Stylus.with_original_structure(style.block(), |structure| {
        vize_l1_to_l2::style::lower_literal_preprocessor_style(structure).unwrap()
    });
    assert_eq!(lowered.block(), products.program().unwrap().block());
    assert_eq!(
        vize_l4::targets::css_rules::emit(&lowered),
        products.css().unwrap()
    );
}

#[test]
fn literal_class_proof_is_discarded_after_escapes_global_selectors_and_partial_failures() {
    for (tail, selector_issue) in [
        (".bad\\:name { width: 2px; }", true),
        (":global(.outside) { width: 2px; }", true),
        (".bad { width: PI; }", false),
        ("emit()", false),
    ] {
        let source =
            format!("<!-- 雪😀 -->\r\n<style lang='styl'>.before {{ width: 1px; }} {tail}</style>");
        let arena = Allocator::default();
        let descriptor = Vue.observe_descriptor(
            &arena,
            &source,
            NativeSfcCompileOptions::default().descriptor,
        );
        let style = descriptor
            .admitted_styles()
            .unwrap()
            .styles()
            .next()
            .unwrap();
        let products = PreprocessorProducts::from_style(style).unwrap();
        let issue = products.program().unwrap_err();
        assert_eq!(
            matches!(issue, LiteralStyleRefusal::Selector(_)),
            selector_issue
        );
        assert!(products.literal_classes().is_none(), "{tail}");
        let retained = products.observation().authored_classes().unwrap();
        let standalone = StyleLanguage::Stylus.authored_classes(style.block().source());
        assert_eq!(Some(retained), standalone.as_ref(), "{tail}");
        let classes = products.classes().unwrap();
        assert_eq!(classes.names(), retained.names(), "{tail}");
        assert_eq!(classes.is_complete(), retained.is_complete(), "{tail}");
        assert!(!classes.is_complete(), "{tail}");
        assert!(classes.names().iter().any(|name| name == "before"));
        assert_eq!(products.css().unwrap_err(), issue);
    }
}

#[test]
fn literal_class_names_reuse_the_existing_resolved_selector_scope_checks() {
    for (selector, expected) in [
        (
            ".parent.parent__title .child",
            vec!["child", "parent", "parent__title"],
        ),
        (
            ":global(.outside) :local(.inside) .tail",
            vec!["inside", "tail"],
        ),
        (".parent [data-x='.ignored'] .real", vec!["parent", "real"]),
    ] {
        assert_eq!(
            vize_l1::css::local_selector_names(selector)
                .unwrap()
                .iter()
                .map(|name| name.as_str())
                .collect::<Vec<_>>(),
            expected,
            "{selector}"
        );
    }
    for selector in [".escaped\\:name", ".雪", ".unbalanced["] {
        assert!(vize_l1::css::local_selector_names(selector).is_none());
    }
}

#[test]
fn refusals_discard_prior_rules_and_retain_authored_structure_and_classes() {
    for (language, body, refused) in [
        (
            StyleLanguage::Scss,
            ".good { width: 1px; } .bad { width: $missing; }",
            "$missing",
        ),
        (
            StyleLanguage::Sass,
            ".good\n  width: 1px\n.bad\n  width: $missing\n",
            "$missing",
        ),
        (
            StyleLanguage::Less,
            ".good { width: 1px; } .bad { width: @missing; }",
            "@missing",
        ),
        (
            StyleLanguage::Stylus,
            ".good\n  width 1px\n.bad\n  width PI\n",
            "PI",
        ),
    ] {
        let root = SourceRoot::new(body).unwrap();
        let products = PreprocessorProducts::read(language, root.whole_block()).unwrap();
        let issue = products.css().unwrap_err();
        assert!(matches!(issue, LiteralStyleRefusal::Value(span) if span.slice(body) == refused));
        assert!(matches!(products.document(None, false, true), Err(error) if error == issue));
        assert!(!products.observation().structure().nodes().is_empty());
        assert_eq!(
            products
                .classes()
                .unwrap()
                .names()
                .iter()
                .map(|name| name.as_str())
                .collect::<Vec<_>>(),
            ["bad", "good"]
        );
    }
}

#[test]
fn unsupported_evaluation_and_dialect_specific_declaration_order_refuse_whole_output() {
    for (language, bodies) in [
        (
            StyleLanguage::Scss,
            [
                "$size: 2px; .a { width: $size; }",
                ".a { &.active { width: 1px; } width: 2px; }",
                "@use 'sheet';",
                ".a { width: calc(1px + 2px); }",
                "/*keep*/ .a { width: 1px; }",
            ],
        ),
        (
            StyleLanguage::Sass,
            [
                "$size: 2px\n.a\n  width: $size\n",
                ".a\n  &.active\n    width: 1px\n  width: 2px\n",
                "@use 'sheet'\n",
                ".a\n  width: calc(1px + 2px)\n",
                "//keep\n.a\n  width: 1px\n",
            ],
        ),
        (
            StyleLanguage::Less,
            [
                "@size: 2px; .a { width: @size; }",
                ".a { &.active { width: 1px; } width: 2px; }",
                ".mixin();",
                ".a { width: 1px + 2px; }",
                "/*keep*/ .a { width: 1px; }",
            ],
        ),
        (
            StyleLanguage::Stylus,
            [
                "size = 2px\n.a\n  width size\n",
                ".a\n  &.active\n    width 1px\n  width 2px\n",
                "@import 'sheet'\n",
                ".a\n  width 1px + 2px\n",
                "//keep\n.a\n  width 1px\n",
            ],
        ),
    ] {
        for body in bodies {
            let root = SourceRoot::new(body).unwrap();
            let products = PreprocessorProducts::read(language, root.whole_block()).unwrap();
            assert!(products.css().is_err(), "{language:?}: {body}");
        }
    }
    let root = SourceRoot::new(".a {width: 1px;}").unwrap();
    assert!(matches!(
        PreprocessorProducts::read(StyleLanguage::Css, root.whole_block()),
        Err(LiteralStyleRefusal::Language)
    ));
}

#[test]
fn indented_structure_must_also_prove_consistent_original_layout() {
    for (language, body, refused) in [
        (
            StyleLanguage::Sass,
            ".a\n    width: 1px\n  height: 2px\n",
            "height: 2px",
        ),
        (StyleLanguage::Sass, ".a\n\twidth: 1px\n", "width: 1px"),
        (
            StyleLanguage::Stylus,
            ".a\n    width 1px\n  height 2px\n",
            "height 2px",
        ),
        (StyleLanguage::Stylus, " .a\n   width 1px\n", ".a"),
    ] {
        let root = SourceRoot::new(body).unwrap();
        let products = PreprocessorProducts::read(language, root.whole_block()).unwrap();
        assert!(matches!(
            products.css(),
            Err(LiteralStyleRefusal::Indentation(span)) if span.slice(body) == refused
        ));
    }
}

#[test]
fn incomplete_and_interpolated_sources_never_publish_partial_rules() {
    for (language, incomplete, interpolation) in [
        (
            StyleLanguage::Scss,
            ".good {width: 1px;} .bad {width: 2px;",
            ".good {width: 1px;} .item-#{$name} {width: 2px;}",
        ),
        (
            StyleLanguage::Sass,
            ".good\n  width: 1px\n.bad\n  content: 'unfinished\n",
            ".good\n  width: 1px\n.item-#{$name}\n  width: 2px\n",
        ),
        (
            StyleLanguage::Less,
            ".good {width: 1px;} .bad {width: 2px;",
            ".good {width: 1px;} .item-@{name} {width: 2px;}",
        ),
        (
            StyleLanguage::Stylus,
            ".good\n  width 1px\n.bad\n  content 'unfinished\n",
            ".good\n  width 1px\n.item-{name}\n  width 2px\n",
        ),
    ] {
        let root = SourceRoot::new(incomplete).unwrap();
        let products = PreprocessorProducts::read(language, root.whole_block()).unwrap();
        assert!(matches!(
            products.css(),
            Err(LiteralStyleRefusal::IncompleteStructure)
        ));
        let root = SourceRoot::new(interpolation).unwrap();
        let products = PreprocessorProducts::read(language, root.whole_block()).unwrap();
        assert!(matches!(
            products.css(),
            Err(LiteralStyleRefusal::Statement(_))
        ));
    }
}
