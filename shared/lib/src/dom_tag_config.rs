//! DOM tag configuration shared between compiler-dom and runtime-dom.

use phf::phf_set;

/// Defines a membership test over byte-string `names` as one slice `match`.
/// rustc lowers it to a length switch and a byte decision tree, so a lookup
/// hashes nothing and costs the same whichever codegen unit its caller lands
/// in. The `phf` sets stay the exported iteration order; the test
/// `membership_tests_match_their_sets` keeps each set and its test equal.
macro_rules! byte_set {
    ($(#[$meta:meta])* $inline:meta, $vis:vis $name:ident, $names:ident, [$($tag:literal),+ $(,)?]) => {
        $(#[$meta])*
        #[$inline]
        $vis fn $name(tag: &str) -> bool {
            matches!(tag.as_bytes(), $($tag)|+)
        }

        #[cfg(test)]
        const $names: &[&[u8]] = &[$($tag),+];
    };
}

/// HTML tags
/// https://developer.mozilla.org/en-US/docs/Web/HTML/Element
pub static HTML_TAGS: phf::Set<&'static str> = phf_set! {
    "html", "body", "base", "head", "link", "meta", "style", "title",
    "address", "article", "aside", "footer", "header", "hgroup",
    "h1", "h2", "h3", "h4", "h5", "h6", "nav", "section",
    "div", "dd", "dl", "dt", "figcaption", "figure", "picture", "hr",
    "img", "li", "main", "ol", "p", "pre", "ul",
    "a", "b", "abbr", "bdi", "bdo", "br", "cite", "code", "data", "dfn",
    "em", "i", "kbd", "mark", "q", "rp", "rt", "ruby", "s", "samp",
    "small", "span", "strong", "sub", "sup", "time", "u", "var", "wbr",
    "area", "audio", "map", "track", "video", "embed", "object", "param",
    "source", "canvas", "script", "noscript", "del", "ins",
    "caption", "col", "colgroup", "table", "thead", "tbody", "td", "th", "tr",
    "button", "datalist", "fieldset", "form", "input", "label", "legend",
    "meter", "optgroup", "option", "output", "progress", "select", "textarea",
    "details", "dialog", "menu", "search", "summary", "template", "blockquote",
    "iframe", "tfoot"
};

/// SVG tags
/// https://developer.mozilla.org/en-US/docs/Web/SVG/Element
pub static SVG_TAGS: phf::Set<&'static str> = phf_set! {
    "svg", "animate", "animateMotion", "animateTransform", "circle",
    "clipPath", "color-profile", "defs", "desc", "discard", "ellipse",
    "feBlend", "feColorMatrix", "feComponentTransfer", "feComposite",
    "feConvolveMatrix", "feDiffuseLighting", "feDisplacementMap",
    "feDistantLight", "feDropShadow", "feFlood", "feFuncA", "feFuncB",
    "feFuncG", "feFuncR", "feGaussianBlur", "feImage", "feMerge",
    "feMergeNode", "feMorphology", "feOffset", "fePointLight",
    "feSpecularLighting", "feSpotLight", "feTile", "feTurbulence",
    "filter", "foreignObject", "g", "hatch", "hatchpath", "image",
    "line", "linearGradient", "marker", "mask", "mesh", "meshgradient",
    "meshpatch", "meshrow", "metadata", "mpath", "path", "pattern",
    "polygon", "polyline", "radialGradient", "rect", "set", "solidcolor",
    "stop", "switch", "symbol", "text", "textPath", "title", "tspan",
    "unknown", "use", "view"
};

/// MathML tags
/// https://www.w3.org/TR/mathml4/ (content elements excluded)
pub static MATH_TAGS: phf::Set<&'static str> = phf_set! {
    "annotation", "annotation-xml", "maction", "maligngroup", "malignmark",
    "math", "menclose", "merror", "mfenced", "mfrac", "mfraction", "mglyph",
    "mi", "mlabeledtr", "mlongdiv", "mmultiscripts", "mn", "mo", "mover",
    "mpadded", "mphantom", "mprescripts", "mroot", "mrow", "ms", "mscarries",
    "mscarry", "msgroup", "msline", "mspace", "msqrt", "msrow", "mstack",
    "mstyle", "msub", "msubsup", "msup", "mtable", "mtd", "mtext", "mtr",
    "munder", "munderover", "none", "semantics"
};

/// Void (self-closing) tags
pub static VOID_TAGS: phf::Set<&'static str> = phf_set! {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr"
};

/// Boolean HTML attributes.
///
/// These attributes are present when their runtime value should be included,
/// and omitted otherwise. Rendering `checked="false"` is still considered
/// present by browsers.
pub static BOOLEAN_ATTRS: phf::Set<&'static str> = phf_set! {
    "allowfullscreen",
    "async",
    "autofocus",
    "autoplay",
    "checked",
    "controls",
    "default",
    "defer",
    "declare",
    "disabled",
    "formnovalidate",
    "hidden",
    "inert",
    "ismap",
    "itemscope",
    "loop",
    "multiple",
    "muted",
    "nomodule",
    "novalidate",
    "nowrap",
    "open",
    "playsinline",
    "readonly",
    "required",
    "reversed",
    "selected",
    "webkitdirectory"
};

/// Check if tag is a valid HTML tag
#[inline(never)]
pub fn is_html_tag(tag: &str) -> bool {
    // These common template tags are checked repeatedly during classification;
    // a length check and one compare each beats the decision tree for them.
    matches!(
        tag,
        "div" | "span" | "p" | "button" | "section" | "input" | "template"
    ) || in_html_tags(tag)
}

byte_set! {
    /// [`is_html_tag`] past its common-tag fast path, kept out of line so the
    /// fast path compiles exactly as a length check and one compare per tag.
    inline(never), in_html_tags, HTML_NAMES, [
        b"html", b"body", b"base", b"head", b"link", b"meta", b"style", b"title", b"address",
        b"article", b"aside", b"footer", b"header", b"hgroup", b"h1", b"h2", b"h3", b"h4", b"h5",
        b"h6", b"nav", b"section", b"div", b"dd", b"dl", b"dt", b"figcaption", b"figure",
        b"picture", b"hr", b"img", b"li", b"main", b"ol", b"p", b"pre", b"ul", b"a", b"b", b"abbr",
        b"bdi", b"bdo", b"br", b"cite", b"code", b"data", b"dfn", b"em", b"i", b"kbd", b"mark",
        b"q", b"rp", b"rt", b"ruby", b"s", b"samp", b"small", b"span", b"strong", b"sub", b"sup",
        b"time", b"u", b"var", b"wbr", b"area", b"audio", b"map", b"track", b"video", b"embed",
        b"object", b"param", b"source", b"canvas", b"script", b"noscript", b"del", b"ins",
        b"caption", b"col", b"colgroup", b"table", b"thead", b"tbody", b"td", b"th", b"tr",
        b"button", b"datalist", b"fieldset", b"form", b"input", b"label", b"legend", b"meter",
        b"optgroup", b"option", b"output", b"progress", b"select", b"textarea", b"details",
        b"dialog", b"menu", b"search", b"summary", b"template", b"blockquote", b"iframe", b"tfoot",
    ]
}

byte_set! {
    /// Check if tag is a valid SVG tag
    inline(never), pub is_svg_tag, SVG_NAMES, [
        b"svg", b"animate", b"animateMotion", b"animateTransform", b"circle", b"clipPath",
        b"color-profile", b"defs", b"desc", b"discard", b"ellipse", b"feBlend", b"feColorMatrix",
        b"feComponentTransfer", b"feComposite", b"feConvolveMatrix", b"feDiffuseLighting",
        b"feDisplacementMap", b"feDistantLight", b"feDropShadow", b"feFlood", b"feFuncA",
        b"feFuncB", b"feFuncG", b"feFuncR", b"feGaussianBlur", b"feImage", b"feMerge",
        b"feMergeNode", b"feMorphology", b"feOffset", b"fePointLight", b"feSpecularLighting",
        b"feSpotLight", b"feTile", b"feTurbulence", b"filter", b"foreignObject", b"g", b"hatch",
        b"hatchpath", b"image", b"line", b"linearGradient", b"marker", b"mask", b"mesh",
        b"meshgradient", b"meshpatch", b"meshrow", b"metadata", b"mpath", b"path", b"pattern",
        b"polygon", b"polyline", b"radialGradient", b"rect", b"set", b"solidcolor", b"stop",
        b"switch", b"symbol", b"text", b"textPath", b"title", b"tspan", b"unknown", b"use",
        b"view",
    ]
}

byte_set! {
    /// Check if tag is a valid MathML tag
    inline(never), pub is_math_ml_tag, MATH_NAMES, [
        b"annotation", b"annotation-xml", b"maction", b"maligngroup", b"malignmark", b"math",
        b"menclose", b"merror", b"mfenced", b"mfrac", b"mfraction", b"mglyph", b"mi",
        b"mlabeledtr", b"mlongdiv", b"mmultiscripts", b"mn", b"mo", b"mover", b"mpadded",
        b"mphantom", b"mprescripts", b"mroot", b"mrow", b"ms", b"mscarries", b"mscarry",
        b"msgroup", b"msline", b"mspace", b"msqrt", b"msrow", b"mstack", b"mstyle", b"msub",
        b"msubsup", b"msup", b"mtable", b"mtd", b"mtext", b"mtr", b"munder", b"munderover",
        b"none", b"semantics",
    ]
}

byte_set! {
    /// Check if tag is a void (self-closing) tag
    inline(never), pub is_void_tag, VOID_NAMES, [
        b"area", b"base", b"br", b"col", b"embed", b"hr", b"img", b"input", b"link", b"meta",
        b"param", b"source", b"track", b"wbr",
    ]
}

byte_set! {
    /// Check if attr is a boolean HTML attribute
    inline(never), pub is_boolean_attr, BOOLEAN_ATTR_NAMES, [
        b"allowfullscreen", b"async", b"autofocus", b"autoplay", b"checked", b"controls",
        b"default", b"defer", b"declare", b"disabled", b"formnovalidate", b"hidden", b"inert",
        b"ismap", b"itemscope", b"loop", b"multiple", b"muted", b"nomodule", b"novalidate",
        b"nowrap", b"open", b"playsinline", b"readonly", b"required", b"reversed", b"selected",
        b"webkitdirectory",
    ]
}

/// Check if tag is a native tag (HTML, SVG, or MathML)
#[inline]
pub fn is_platform_tag(tag: &str) -> bool {
    is_html_tag(tag) || is_svg_tag(tag) || is_math_ml_tag(tag)
}

/// Special tags that contain raw text
pub static RAW_TEXT_TAGS: phf::Set<&'static str> = phf_set! {
    "style", "script", "textarea", "title"
};

byte_set! {
    /// Check if tag contains raw text
    inline(always), pub is_raw_text_tag, RAW_TEXT_NAMES, [
        b"style", b"script", b"textarea", b"title",
    ]
}

/// RCDATA tags (parsed character data)
pub static RCDATA_TAGS: phf::Set<&'static str> = phf_set! {
    "textarea", "title"
};

byte_set! {
    /// Check if tag is an RCDATA tag
    inline(always), pub is_rcdata_tag, RCDATA_NAMES, [
        b"textarea", b"title",
    ]
}

#[cfg(test)]
mod tests {
    use super::{
        BOOLEAN_ATTR_NAMES, BOOLEAN_ATTRS, HTML_NAMES, HTML_TAGS, MATH_NAMES, MATH_TAGS,
        RAW_TEXT_NAMES, RAW_TEXT_TAGS, RCDATA_NAMES, RCDATA_TAGS, SVG_NAMES, SVG_TAGS, VOID_NAMES,
        VOID_TAGS, is_boolean_attr, is_html_tag, is_math_ml_tag, is_raw_text_tag, is_rcdata_tag,
        is_svg_tag, is_void_tag,
    };

    type Table = (
        &'static phf::Set<&'static str>,
        &'static [&'static [u8]],
        fn(&str) -> bool,
    );

    const TABLES: [Table; 7] = [
        (&HTML_TAGS, HTML_NAMES, is_html_tag),
        (&SVG_TAGS, SVG_NAMES, is_svg_tag),
        (&MATH_TAGS, MATH_NAMES, is_math_ml_tag),
        (&VOID_TAGS, VOID_NAMES, is_void_tag),
        (&BOOLEAN_ATTRS, BOOLEAN_ATTR_NAMES, is_boolean_attr),
        (&RAW_TEXT_TAGS, RAW_TEXT_NAMES, is_raw_text_tag),
        (&RCDATA_TAGS, RCDATA_NAMES, is_rcdata_tag),
    ];

    /// A test admits exactly its `names` (one `match` arm each), the names are
    /// distinct, each is in the exported set, and the counts agree: so the test
    /// and the set hold the same keys, byte for byte and case for case.
    #[test]
    fn membership_tests_match_their_sets() {
        for (set, names, test) in TABLES {
            assert_eq!(names.len(), set.len());
            for (at, name) in names.iter().enumerate() {
                let name = core::str::from_utf8(name).unwrap_or("");
                assert_eq!(set.get_key(name), Some(&name));
                assert!(test(name), "{name:?}");
                let repeated = names
                    .iter()
                    .skip(at + 1)
                    .any(|other| *other == name.as_bytes());
                assert!(!repeated, "{name:?}");
            }
            for name in set.iter() {
                assert!(test(name), "{name:?}");
            }
        }
    }

    #[test]
    fn html_fast_path_tags_are_html_tags() {
        for tag in ["div", "span", "p", "button", "section", "input", "template"] {
            assert_eq!(HTML_TAGS.get_key(tag), Some(&tag));
            assert!(super::in_html_tags(tag), "{tag}");
        }
    }

    #[test]
    fn membership_tests_reject_near_misses() {
        let probes = [
            "",
            "DIV",
            "Svg",
            "feblend",
            "FEBLEND",
            "button-extra",
            "custom-element",
            "é",
            "div\0",
            "\0div",
            "template:slot",
            "titl",
            "titles",
            "annotation-xm",
            "webkitdirectoryx",
        ];
        for (set, _, test) in TABLES {
            for probe in probes {
                assert_eq!(set.get_key(probe), None);
                assert!(!test(probe), "{probe:?}");
            }
        }
    }

    #[test]
    fn test_html_tags() {
        assert!(is_html_tag("div"));
        assert!(is_html_tag("search"));
        assert!(is_html_tag("span"));
        assert!(is_html_tag("template"));
        assert!(!is_html_tag("custom-element"));
    }

    #[test]
    fn test_svg_tags() {
        assert!(is_svg_tag("svg"));
        assert!(is_svg_tag("path"));
        assert!(is_svg_tag("circle"));
        assert!(!is_svg_tag("div"));
    }

    #[test]
    fn test_void_tags() {
        assert!(is_void_tag("br"));
        assert!(is_void_tag("img"));
        assert!(is_void_tag("input"));
        assert!(!is_void_tag("div"));
    }

    #[test]
    fn test_boolean_attrs() {
        assert!(is_boolean_attr("checked"));
        assert!(is_boolean_attr("declare"));
        assert!(is_boolean_attr("disabled"));
        assert!(is_boolean_attr("nowrap"));
        assert!(is_boolean_attr("webkitdirectory"));
        assert!(!is_boolean_attr("aria-label"));
    }

    #[test]
    fn test_raw_text_tags() {
        assert!(is_raw_text_tag("script"));
        assert!(is_raw_text_tag("style"));
        assert!(!is_raw_text_tag("div"));
    }
}
