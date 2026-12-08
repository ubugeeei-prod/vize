//! Translations for the HTML content-model checker (`vue/permitted-contents`,
//! Davinci P4-11a): one message and one help text per violation class.
//!
//! `{child}` and `{parent}` arrive already quoted (`<div>`, `<p>`, `text`).

use rustc_hash::FxHashMap;

type MessageMap = FxHashMap<&'static str, &'static str>;

/// Insert every entry into the English message map.
pub(crate) fn register(messages: &mut MessageMap) {
    for &(key, en) in ENTRIES {
        messages.insert(key, en);
    }
}

/// `(key, en)`.
static ENTRIES: &[(&str, &str)] = &[
    (
        "html/cross-component-nesting.help",
        "**Why:** the browser re-parses the rendered HTML of the whole page, so a child component's root element is nested exactly where the parent renders the component. Each template is valid on its own; together they are not, and the browser's DOM will not match the virtual DOM (hydration mismatch).\n\n**Fix:** render the component where its root element is permitted, or change the parent element or the child's root element (for example `<div>` instead of `<p>` around block-level components).",
    ),
    ("vue/permitted-contents.evidence", "{parent} is open here"),
    (
        "vue/permitted-contents.paragraph-auto-closed",
        "{child} closes the open {parent}: the browser ends the paragraph before it, so the rendered DOM will not match this template",
    ),
    (
        "vue/permitted-contents.heading-auto-closed",
        "{child} closes the open {parent}: the HTML parser never nests headings",
    ),
    (
        "vue/permitted-contents.list-item-auto-closed",
        "{child} closes the open {parent}: the HTML parser ends the previous item first",
    ),
    (
        "vue/permitted-contents.nested-form-dropped",
        "{child} is ignored by the HTML parser: {parent} is still open, and forms cannot nest",
    ),
    (
        "vue/permitted-contents.formatting-adopted",
        "{child} cannot be nested in {parent}: the HTML parser closes the outer one and moves the content",
    ),
    (
        "vue/permitted-contents.button-auto-closed",
        "{child} closes the open {parent}: a button cannot contain a button",
    ),
    (
        "vue/permitted-contents.select-auto-closed",
        "{child} closes the open {parent}: the HTML parser ends the select element first",
    ),
    (
        "vue/permitted-contents.implied-end-tag-closed",
        "{child} implicitly closes {parent}",
    ),
    (
        "vue/permitted-contents.table-part-misplaced",
        "{child} is not inserted inside {parent}: the HTML parser only accepts it in its place in a table",
    ),
    (
        "vue/permitted-contents.table-wrapper-inserted",
        "{child} directly inside {parent} gets an implied wrapper (<tbody>, <tr> or <colgroup>) from the HTML parser",
    ),
    (
        "vue/permitted-contents.table-auto-closed",
        "{child} closes the open {parent}",
    ),
    (
        "vue/permitted-contents.foster-parented",
        "{child} is moved out of {parent}: the HTML parser places content that is not table structure before the table",
    ),
    (
        "vue/permitted-contents.form-in-table-emptied",
        "{child} is not inserted inside {parent}: within table structure the HTML parser closes a form immediately",
    ),
    (
        "vue/permitted-contents.foreign-content-breakout",
        "{child} breaks out of {parent}: the HTML parser ends SVG/MathML content at this tag",
    ),
    (
        "vue/permitted-contents.document-element-dropped",
        "{child} is ignored by the HTML parser inside page content",
    ),
    (
        "vue/permitted-contents.image-renamed",
        "{child} is parsed as <img> by the HTML parser",
    ),
    (
        "vue/permitted-contents.raw-text-content",
        "{child} inside {parent} is parsed as text, not markup",
    ),
    (
        "vue/permitted-contents.void-element-content",
        "{child} cannot be placed inside {parent}: the HTML parser closes that element immediately",
    ),
    (
        "vue/permitted-contents.phrasing-content-expected",
        "{child} is not phrasing content, but {parent} only permits phrasing content",
    ),
    (
        "vue/permitted-contents.interactive-content-nested",
        "{child} is interactive content and cannot be nested in {parent}",
    ),
    (
        "vue/permitted-contents.child-not-permitted",
        "{child} is not permitted as a child of {parent}",
    ),
    (
        "vue/permitted-contents.help.parser",
        "**Why:** the browser builds the DOM by re-parsing the rendered HTML (server-side rendering, static content inserted with `innerHTML`). Where this template disagrees with the HTML parser, the browser's DOM differs from the virtual DOM: hydration mismatches, and styles and scripts see a different tree.\n\n**Fix:** move the element to a place its parent accepts, or change the outer element (for example `<div>` instead of `<p>`, `<tbody>` around table rows).",
    ),
    (
        "vue/permitted-contents.help.content-model",
        "**Why:** the HTML standard's content models define which elements may contain which. The browser builds this DOM as written, but the document is non-conforming: assistive technology, validators and future parsers may treat it differently.\n\n**Fix:** use an element the parent permits (phrasing content such as `<span>` inside `<p>`/`<span>`, `<li>` inside lists), or restructure so interactive elements are not nested.",
    ),
];
