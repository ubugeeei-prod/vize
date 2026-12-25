// Generated from whatwg.tsv by html_content_model/facts/render.rs; do not edit.
// Regenerate: VIZE_BLESS_CONTENT_MODEL_TABLES=1 cargo test -p vize_linter_rule --lib html_content_model::facts
use super::{Attr, Bits, Cond, ElemId, Members, Ns};

/// The longest table name, in bytes.
pub(super) const LONGEST_NAME: usize = 15;

/// Every element, by id.
pub(super) static NAMES: [(Ns, &str); 146] = [
    (Ns::Html, "address"), (Ns::Html, "applet"), (Ns::Html, "area"), (Ns::Html, "article"),
    (Ns::Html, "aside"), (Ns::Html, "base"), (Ns::Html, "basefont"), (Ns::Html, "bgsound"),
    (Ns::Html, "blockquote"), (Ns::Html, "body"), (Ns::Html, "br"), (Ns::Html, "button"),
    (Ns::Html, "caption"), (Ns::Html, "center"), (Ns::Html, "col"), (Ns::Html, "colgroup"),
    (Ns::Html, "dd"), (Ns::Html, "details"), (Ns::Html, "dir"), (Ns::Html, "div"),
    (Ns::Html, "dl"), (Ns::Html, "dt"), (Ns::Html, "embed"), (Ns::Html, "fieldset"),
    (Ns::Html, "figcaption"), (Ns::Html, "figure"), (Ns::Html, "footer"), (Ns::Html, "form"),
    (Ns::Html, "frame"), (Ns::Html, "frameset"), (Ns::Html, "h1"), (Ns::Html, "h2"),
    (Ns::Html, "h3"), (Ns::Html, "h4"), (Ns::Html, "h5"), (Ns::Html, "h6"),
    (Ns::Html, "head"), (Ns::Html, "header"), (Ns::Html, "hgroup"), (Ns::Html, "hr"),
    (Ns::Html, "html"), (Ns::Html, "iframe"), (Ns::Html, "img"), (Ns::Html, "input"),
    (Ns::Html, "keygen"), (Ns::Html, "li"), (Ns::Html, "link"), (Ns::Html, "listing"),
    (Ns::Html, "main"), (Ns::Html, "marquee"), (Ns::Html, "menu"), (Ns::Html, "meta"),
    (Ns::Html, "nav"), (Ns::Html, "noembed"), (Ns::Html, "noframes"), (Ns::Html, "noscript"),
    (Ns::Html, "object"), (Ns::Html, "ol"), (Ns::Html, "p"), (Ns::Html, "param"),
    (Ns::Html, "plaintext"), (Ns::Html, "pre"), (Ns::Html, "script"), (Ns::Html, "search"),
    (Ns::Html, "section"), (Ns::Html, "select"), (Ns::Html, "source"), (Ns::Html, "style"),
    (Ns::Html, "summary"), (Ns::Html, "table"), (Ns::Html, "tbody"), (Ns::Html, "td"),
    (Ns::Html, "template"), (Ns::Html, "textarea"), (Ns::Html, "tfoot"), (Ns::Html, "th"),
    (Ns::Html, "thead"), (Ns::Html, "title"), (Ns::Html, "tr"), (Ns::Html, "track"),
    (Ns::Html, "ul"), (Ns::Html, "wbr"), (Ns::Html, "xmp"), (Ns::MathMl, "mi"),
    (Ns::MathMl, "mo"), (Ns::MathMl, "mn"), (Ns::MathMl, "ms"), (Ns::MathMl, "mtext"),
    (Ns::MathMl, "annotation-xml"), (Ns::Svg, "foreignObject"), (Ns::Svg, "desc"), (Ns::Svg, "title"),
    (Ns::Html, "optgroup"), (Ns::Html, "option"), (Ns::Html, "rb"), (Ns::Html, "rp"),
    (Ns::Html, "rt"), (Ns::Html, "rtc"), (Ns::Html, "dialog"), (Ns::Html, "b"),
    (Ns::Html, "big"), (Ns::Html, "code"), (Ns::Html, "em"), (Ns::Html, "i"),
    (Ns::Html, "nobr"), (Ns::Html, "ruby"), (Ns::Html, "s"), (Ns::Html, "small"),
    (Ns::Html, "span"), (Ns::Html, "strong"), (Ns::Html, "strike"), (Ns::Html, "sub"),
    (Ns::Html, "sup"), (Ns::Html, "tt"), (Ns::Html, "u"), (Ns::Html, "var"),
    (Ns::Html, "font"), (Ns::Html, "a"), (Ns::Html, "audio"), (Ns::Html, "canvas"),
    (Ns::Html, "del"), (Ns::Html, "ins"), (Ns::Html, "map"), (Ns::Html, "slot"),
    (Ns::Html, "video"), (Ns::Html, "abbr"), (Ns::Html, "bdi"), (Ns::Html, "bdo"),
    (Ns::Html, "cite"), (Ns::Html, "data"), (Ns::Html, "datalist"), (Ns::Html, "dfn"),
    (Ns::Html, "kbd"), (Ns::Html, "label"), (Ns::Html, "mark"), (Ns::MathMl, "math"),
    (Ns::Html, "meter"), (Ns::Html, "output"), (Ns::Html, "picture"), (Ns::Html, "progress"),
    (Ns::Html, "q"), (Ns::Html, "samp"), (Ns::Html, "selectedcontent"), (Ns::Svg, "svg"),
    (Ns::Html, "time"), (Ns::Html, "legend"),
];

/// Every checker row, by [`super::Row`].
pub(super) static ROWS: [Members; 27] = [
    // set special
    Members { always: Bits([0xffffffffffffffff, 0x000000000fffffff, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#special" },
    // set scope
    Members { always: Bits([0x0102010000001002, 0x000000000ff809a2, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#has-an-element-in-scope" },
    // set button-scope
    Members { always: Bits([0x0102010000001802, 0x000000000ff809a2, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#has-an-element-in-button-scope" },
    // set marker
    Members { always: Bits([0x0102000000001002, 0x0000000000000980, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#concept-parser-marker" },
    // set implied-end
    Members { always: Bits([0x0400200000210000, 0x00000003f0000000, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#generate-implied-end-tags" },
    // set closes-p
    Members { always: Bits([0xb615a0efcfbf2119, 0x0000000400050031, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-inbody" },
    // set heading
    Members { always: Bits([0x0000000fc0000000, 0x0000000000000000, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-inbody" },
    // set list-item-loop-transparent
    Members { always: Bits([0x0400000000080001, 0x0000000000000000, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-inbody" },
    // set table-part
    Members { always: Bits([0x000000000000d000, 0x0000000000005cc0, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-incaption" },
    // set document-part
    Members { always: Bits([0x0000011030000200, 0x0000000000000000, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-inbody" },
    // set raw-text
    Members { always: Bits([0x5060020000000000, 0x0000000000042208, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#generic-raw-text-element-parsing-algorithm" },
    // set scripting-dependent
    Members { always: Bits([0x0080000000000000, 0x0000000000000000, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-inbody" },
    // set void
    Members { always: Bits([0x08085c80004044e4, 0x0000000000028004, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-inbody" },
    // set foreign-breakout
    Members { always: Bits([0x260ca49fc0792700, 0x000ffff800010020, 0x0000000000000000, 0x0000000000000000]), conditional: &[(116, Cond::Has(Attr::FontPresentational))], text: false, anchor: "parsing.html#parsing-main-inforeign" },
    // set mathml-text-integration
    Members { always: Bits([0x0000000000000000, 0x0000000000f80000, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#mathml-text-integration-point" },
    // set html-integration
    Members { always: Bits([0x0000000000000000, 0x000000000e000000, 0x0000000000000000, 0x0000000000000000]), conditional: &[(88, Cond::Has(Attr::EncodingHtml))], text: false, anchor: "parsing.html#html-integration-point" },
    // set table-children
    Members { always: Bits([0x4000000008009000, 0x0000000000001548, 0x0000000000000000, 0x0000000000000000]), conditional: &[(43, Cond::Has(Attr::TypeHidden))], text: false, anchor: "parsing.html#parsing-main-intable" },
    // set table-wrapped
    Members { always: Bits([0x0000000000004000, 0x0000000000004880, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-intable" },
    // set section-children
    Members { always: Bits([0x4000000008000000, 0x0000000000004108, 0x0000000000000000, 0x0000000000000000]), conditional: &[(43, Cond::Has(Attr::TypeHidden))], text: false, anchor: "parsing.html#parsing-main-intbody" },
    // set section-wrapped
    Members { always: Bits([0x0000000000000000, 0x0000000000000880, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-intbody" },
    // set row-children
    Members { always: Bits([0x4000000008000000, 0x0000000000000988, 0x0000000000000000, 0x0000000000000000]), conditional: &[(43, Cond::Has(Attr::TypeHidden))], text: false, anchor: "parsing.html#parsing-main-intr" },
    // set colgroup-children
    Members { always: Bits([0x0000000000004000, 0x0000000000000100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "parsing.html#parsing-main-incolgroup" },
    // set transparent
    Members { always: Bits([0x0100000000000000, 0x1fe0000000000000, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "dom.html#transparent" },
    // category phrasing
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "dom.html#phrasing-content" },
    // category heading
    Members { always: Bits([0x0000004fc0000000, 0x0000000000000000, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "dom.html#heading-content" },
    // category interactive
    Members { always: Bits([0x0000020000420800, 0x0000000000000202, 0x0000000000000020, 0x0000000000000000]), conditional: &[(117, Cond::Has(Attr::Href)), (118, Cond::Has(Attr::Controls)), (42, Cond::Has(Attr::Usemap)), (42, Cond::Has(Attr::Controls)), (43, Cond::Lacks(Attr::TypeHidden)), (124, Cond::Has(Attr::Controls))], text: false, anchor: "dom.html#interactive-content" },
    // category script-supporting
    Members { always: Bits([0x4000000000000000, 0x0000000000000100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "dom.html#script-supporting-elements-2" },
];

/// Each element's index into [`CHILDREN`]; `u8::MAX` when it has none.
pub(super) static CHILD_SLOTS: [u8; 146] = [
    255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0, 255, 255, 255, 1,
    255, 255, 255, 255, 2, 255, 255, 255, 255, 255, 255, 255, 255, 255, 3, 4,
    5, 6, 7, 8, 255, 255, 9, 255, 255, 255, 255, 255, 255, 255, 255, 255,
    255, 255, 10, 255, 255, 255, 255, 255, 255, 11, 12, 255, 255, 13, 255, 255,
    255, 255, 255, 255, 14, 15, 16, 255, 255, 255, 17, 255, 18, 255, 19, 255,
    20, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255,
    21, 255, 255, 22, 255, 23, 24, 25, 255, 26, 27, 28, 29, 30, 255, 31,
    32, 255, 33, 34, 255, 255, 255, 255, 255, 255, 255, 255, 255, 35, 36, 37,
    38, 39, 255, 40, 41, 42, 43, 255, 44, 45, 46, 47, 48, 49, 255, 255,
    50, 51,
];

/// The `children` rows, in element id order.
pub(super) static CHILDREN: [Members; 52] = [
    // children button
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:button" },
    // children colgroup
    Members { always: Bits([0x0000000000004000, 0x0000000000000100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:colgroup" },
    // children dl
    Members { always: Bits([0x4000000000290000, 0x0000000000000100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:dl" },
    // children h1
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "sections.html#the-h1,-h2,-h3,-h4,-h5,-and-h6-elements" },
    // children h2
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "sections.html#the-h1,-h2,-h3,-h4,-h5,-and-h6-elements" },
    // children h3
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "sections.html#the-h1,-h2,-h3,-h4,-h5,-and-h6-elements" },
    // children h4
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "sections.html#the-h1,-h2,-h3,-h4,-h5,-and-h6-elements" },
    // children h5
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "sections.html#the-h1,-h2,-h3,-h4,-h5,-and-h6-elements" },
    // children h6
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "sections.html#the-h1,-h2,-h3,-h4,-h5,-and-h6-elements" },
    // children hgroup
    Members { always: Bits([0x4400000fc0000000, 0x0000000000000100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:hgroup" },
    // children menu
    Members { always: Bits([0x4000200000000000, 0x0000000000000100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:menu" },
    // children ol
    Members { always: Bits([0x4000200000000000, 0x0000000000000100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:ol" },
    // children p
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:p" },
    // children pre
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:pre" },
    // children summary
    Members { always: Bits([0x41800e4fc0400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:summary" },
    // children table
    Members { always: Bits([0x4000000000009000, 0x0000000000005540, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:table" },
    // children tbody
    Members { always: Bits([0x4000000000000000, 0x0000000000004100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:tbody" },
    // children tfoot
    Members { always: Bits([0x4000000000000000, 0x0000000000004100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:tfoot" },
    // children thead
    Members { always: Bits([0x4000000000000000, 0x0000000000004100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:thead" },
    // children tr
    Members { always: Bits([0x4000000000000000, 0x0000000000000980, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:tr" },
    // children ul
    Members { always: Bits([0x4000200000000000, 0x0000000000000100, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:ul" },
    // children rt
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:rt" },
    // children b
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:b" },
    // children code
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:code" },
    // children em
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:em" },
    // children i
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:i" },
    // children ruby
    Members { always: Bits([0x41800e0000400c00, 0xffedbee980020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:ruby" },
    // children s
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:s" },
    // children small
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:small" },
    // children span
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:span" },
    // children strong
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:strong" },
    // children sub
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "text-level-semantics.html#the-sub-and-sup-elements" },
    // children sup
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "text-level-semantics.html#the-sub-and-sup-elements" },
    // children u
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:u" },
    // children var
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:var" },
    // children abbr
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:abbr" },
    // children bdi
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:bdi" },
    // children bdo
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:bdo" },
    // children cite
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:cite" },
    // children data
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:data" },
    // children dfn
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:dfn" },
    // children kbd
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:kbd" },
    // children label
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:label" },
    // children mark
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:mark" },
    // children meter
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:meter" },
    // children output
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:output" },
    // children picture
    Members { always: Bits([0x4000040000000000, 0x0000000000000104, 0x0000000000000000, 0x0000000000000000]), conditional: &[], text: false, anchor: "indices.html#elements-3:picture" },
    // children progress
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:progress" },
    // children q
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:q" },
    // children samp
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:samp" },
    // children time
    Members { always: Bits([0x41800e0000400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:time" },
    // children legend
    Members { always: Bits([0x41800e4fc0400c00, 0xffedbee800020302, 0x000000000001ffff, 0x0000000000000000]), conditional: &[(2, Cond::InMap), (46, Cond::BodyOk), (51, Cond::Has(Attr::Itemprop))], text: true, anchor: "indices.html#elements-3:legend" },
];

/// The ids of a lowercase tag in `[Html, Svg, MathMl]`.
#[inline(never)]
pub(super) fn lower_ids(tag: &[u8]) -> [Option<ElemId>; 3] {
    match tag {
        b"a" => [Some(117), None, None],
        b"abbr" => [Some(125), None, None],
        b"address" => [Some(0), None, None],
        b"annotation-xml" => [None, None, Some(88)],
        b"applet" => [Some(1), None, None],
        b"area" => [Some(2), None, None],
        b"article" => [Some(3), None, None],
        b"aside" => [Some(4), None, None],
        b"audio" => [Some(118), None, None],
        b"b" => [Some(99), None, None],
        b"base" => [Some(5), None, None],
        b"basefont" => [Some(6), None, None],
        b"bdi" => [Some(126), None, None],
        b"bdo" => [Some(127), None, None],
        b"bgsound" => [Some(7), None, None],
        b"big" => [Some(100), None, None],
        b"blockquote" => [Some(8), None, None],
        b"body" => [Some(9), None, None],
        b"br" => [Some(10), None, None],
        b"button" => [Some(11), None, None],
        b"canvas" => [Some(119), None, None],
        b"caption" => [Some(12), None, None],
        b"center" => [Some(13), None, None],
        b"cite" => [Some(128), None, None],
        b"code" => [Some(101), None, None],
        b"col" => [Some(14), None, None],
        b"colgroup" => [Some(15), None, None],
        b"data" => [Some(129), None, None],
        b"datalist" => [Some(130), None, None],
        b"dd" => [Some(16), None, None],
        b"del" => [Some(120), None, None],
        b"desc" => [None, Some(90), None],
        b"details" => [Some(17), None, None],
        b"dfn" => [Some(131), None, None],
        b"dialog" => [Some(98), None, None],
        b"dir" => [Some(18), None, None],
        b"div" => [Some(19), None, None],
        b"dl" => [Some(20), None, None],
        b"dt" => [Some(21), None, None],
        b"em" => [Some(102), None, None],
        b"embed" => [Some(22), None, None],
        b"fieldset" => [Some(23), None, None],
        b"figcaption" => [Some(24), None, None],
        b"figure" => [Some(25), None, None],
        b"font" => [Some(116), None, None],
        b"footer" => [Some(26), None, None],
        b"foreignobject" => [None, Some(89), None],
        b"form" => [Some(27), None, None],
        b"frame" => [Some(28), None, None],
        b"frameset" => [Some(29), None, None],
        b"h1" => [Some(30), None, None],
        b"h2" => [Some(31), None, None],
        b"h3" => [Some(32), None, None],
        b"h4" => [Some(33), None, None],
        b"h5" => [Some(34), None, None],
        b"h6" => [Some(35), None, None],
        b"head" => [Some(36), None, None],
        b"header" => [Some(37), None, None],
        b"hgroup" => [Some(38), None, None],
        b"hr" => [Some(39), None, None],
        b"html" => [Some(40), None, None],
        b"i" => [Some(103), None, None],
        b"iframe" => [Some(41), None, None],
        b"img" => [Some(42), None, None],
        b"input" => [Some(43), None, None],
        b"ins" => [Some(121), None, None],
        b"kbd" => [Some(132), None, None],
        b"keygen" => [Some(44), None, None],
        b"label" => [Some(133), None, None],
        b"legend" => [Some(145), None, None],
        b"li" => [Some(45), None, None],
        b"link" => [Some(46), None, None],
        b"listing" => [Some(47), None, None],
        b"main" => [Some(48), None, None],
        b"map" => [Some(122), None, None],
        b"mark" => [Some(134), None, None],
        b"marquee" => [Some(49), None, None],
        b"math" => [None, None, Some(135)],
        b"menu" => [Some(50), None, None],
        b"meta" => [Some(51), None, None],
        b"meter" => [Some(136), None, None],
        b"mi" => [None, None, Some(83)],
        b"mn" => [None, None, Some(85)],
        b"mo" => [None, None, Some(84)],
        b"ms" => [None, None, Some(86)],
        b"mtext" => [None, None, Some(87)],
        b"nav" => [Some(52), None, None],
        b"nobr" => [Some(104), None, None],
        b"noembed" => [Some(53), None, None],
        b"noframes" => [Some(54), None, None],
        b"noscript" => [Some(55), None, None],
        b"object" => [Some(56), None, None],
        b"ol" => [Some(57), None, None],
        b"optgroup" => [Some(92), None, None],
        b"option" => [Some(93), None, None],
        b"output" => [Some(137), None, None],
        b"p" => [Some(58), None, None],
        b"param" => [Some(59), None, None],
        b"picture" => [Some(138), None, None],
        b"plaintext" => [Some(60), None, None],
        b"pre" => [Some(61), None, None],
        b"progress" => [Some(139), None, None],
        b"q" => [Some(140), None, None],
        b"rb" => [Some(94), None, None],
        b"rp" => [Some(95), None, None],
        b"rt" => [Some(96), None, None],
        b"rtc" => [Some(97), None, None],
        b"ruby" => [Some(105), None, None],
        b"s" => [Some(106), None, None],
        b"samp" => [Some(141), None, None],
        b"script" => [Some(62), None, None],
        b"search" => [Some(63), None, None],
        b"section" => [Some(64), None, None],
        b"select" => [Some(65), None, None],
        b"selectedcontent" => [Some(142), None, None],
        b"slot" => [Some(123), None, None],
        b"small" => [Some(107), None, None],
        b"source" => [Some(66), None, None],
        b"span" => [Some(108), None, None],
        b"strike" => [Some(110), None, None],
        b"strong" => [Some(109), None, None],
        b"style" => [Some(67), None, None],
        b"sub" => [Some(111), None, None],
        b"summary" => [Some(68), None, None],
        b"sup" => [Some(112), None, None],
        b"svg" => [None, Some(143), None],
        b"table" => [Some(69), None, None],
        b"tbody" => [Some(70), None, None],
        b"td" => [Some(71), None, None],
        b"template" => [Some(72), None, None],
        b"textarea" => [Some(73), None, None],
        b"tfoot" => [Some(74), None, None],
        b"th" => [Some(75), None, None],
        b"thead" => [Some(76), None, None],
        b"time" => [Some(144), None, None],
        b"title" => [Some(77), Some(91), None],
        b"tr" => [Some(78), None, None],
        b"track" => [Some(79), None, None],
        b"tt" => [Some(113), None, None],
        b"u" => [Some(114), None, None],
        b"ul" => [Some(80), None, None],
        b"var" => [Some(115), None, None],
        b"video" => [Some(124), None, None],
        b"wbr" => [Some(81), None, None],
        b"xmp" => [Some(82), None, None],
        _ => [None; 3],
    }
}
