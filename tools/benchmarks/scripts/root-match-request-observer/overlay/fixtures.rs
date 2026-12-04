pub fn cases() -> Vec<(&'static str, String)> {
    let mut rows = Vec::new();
    let mut add = |id, header: &str| {
        rows.push((id, format!("{header}<p v-when=\"_\"/></template>")));
    };
    for (id, header) in [
        ("ordinary", "<template>"),
        ("original", "<template v-match=\"result\" lang=\"html\">"),
        ("single", "<template v-match='result'>"),
        ("unquoted", "<template v-match=result>"),
        ("empty-double", "<template v-match=\"\">"),
        ("empty-single", "<template v-match=''>"),
        ("empty-unquoted", "<template v-match=>"),
        ("bare", "<template v-match>"),
        ("spaces", "<template v-match=\"  result  \">"),
        ("whitespace", "<template\r\nv-match\t=\r\n'\t result\r\n' >"),
        ("unicode", "<template v-match=\"雪😀café\">"),
        ("entity-named", "<template v-match=\"a &amp;&amp; b\">"),
        ("entity-numeric", "<template v-match=\"&#x1f600; + &#65;\">"),
        ("entity-multiscalar", "<template v-match=\"&NotEqualTilde;\">"),
        ("entity-unknown", "<template v-match=\"&unknown; &amp\">"),
        ("duplicate", "<template v-match=\"first\" v-match=\"second\">"),
        ("duplicate-bare", "<template v-match v-match=\"second\">"),
        ("duplicate-last-bare", "<template v-match=\"first\" v-match>"),
        ("duplicate-empty", "<template v-match='' v-match=\"second\">"),
        ("qualified-arg", "<template v-match:arg=\"result\">"),
        ("qualified-dynamic", "<template v-match:[arg]=\"result\">"),
        ("qualified-modifier", "<template v-match.once=\"result\">"),
        ("qualified-arg-modifier", "<template v-match:arg.once=\"result\">"),
        ("qualified-first", "<template v-match:arg=\"first\" v-match=\"second\">"),
        ("qualified-last", "<template v-match=\"first\" v-match.once=\"second\">"),
        ("empty-modifier", "<template v-match.=\"result\">"),
        ("two-empty-modifiers", "<template v-match..=\"result\">"),
        ("empty-argument", "<template v-match:=\"result\">"),
        ("empty-dynamic", "<template v-match:[]=\"result\">"),
        ("malformed-dynamic", "<template v-match:[arg=\"result\">"),
        ("frozen-first", "<template v-pre v-match=\"result\">"),
        ("frozen-last", "<template v-match=\"result\" v-pre>"),
        ("frozen-arg", "<template v-match=\"result\" v-pre:arg>"),
        ("frozen-modifier", "<template v-pre.once v-match=\"result\">"),
        ("frozen-empty", "<template v-match=\"result\" v-pre.>"),
        ("quoted-greater", "<template v-match=\"a > b\">"),
        ("quoted-less", "<template v-match=\"a < b\">"),
        ("invalid-expression", "<template v-match=\"(\">"),
        ("adjacent-attribute", "<template id=\"x\"v-match=\"result\">"),
        ("unexpected-equals", "<template = v-match=\"result\">"),
        ("unexpected-slash", "<template / x v-match=\"result\">"),
        ("uppercase", "<template V-MATCH=\"result\">"),
        ("lookalike", "<template data-v-match=\"result\">"),
        ("pug", "<template lang=\"pug\" v-match=\"result\">"),
        ("external", "<template src=\"./other.html\" v-match=\"result\">"),
    ] {
        add(id, header);
    }
    rows.extend([
        ("crlf-prefix", "<!-- 雪😀 -->\r\n<script>const result = 1</script>\r\n<template v-match=\"result\">\r\n<p/>\r\n</template>".into()),
        ("bom", "\u{feff}<template v-match=\"result\"><p/></template>".into()),
        ("self-closing", "<template v-match=\"result\"/>".into()),
        ("missing-close", "<template v-match=\"result\"><p/>".into()),
        ("unclosed-quote", "<template v-match=\"result><p/></template>".into()),
        ("missing-open-end", "<template v-match=\"result\"".into()),
        ("duplicate-template", "<template v-match=\"first\"><p/></template><template v-match=\"second\"><p/></template>".into()),
        ("script-only", "<script>const result = 1</script>".into()),
        ("body-only", "<template><div v-match=\"result\"/></template>".into()),
    ]);
    rows
}
