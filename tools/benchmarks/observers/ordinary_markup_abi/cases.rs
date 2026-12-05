//! Fixed source recipes; copied identically into both actual sources.
use serde::Serialize;

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Operation {
    OrdinaryView,
    RankedMetadata,
    PublicLinter,
}
#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
pub struct Case {
    pub id: &'static str,
    pub operation: Operation,
    pub rows: usize,
    pub dom: bool,
    pub document: bool,
    pub flags: bool,
    pub duplicates: bool,
    pub sfc: bool,
    pub default_registry: bool,
}
const fn view(id: &'static str, rows: usize, dom: bool) -> Case {
    Case {
        id,
        operation: Operation::OrdinaryView,
        rows,
        dom,
        document: false,
        flags: false,
        duplicates: false,
        sfc: false,
        default_registry: false,
    }
}
const fn metadata(
    id: &'static str,
    rows: usize,
    document: bool,
    flags: bool,
    duplicates: bool,
) -> Case {
    Case {
        id,
        operation: Operation::RankedMetadata,
        rows,
        dom: false,
        document,
        flags,
        duplicates,
        sfc: false,
        default_registry: false,
    }
}
const fn policy(
    id: &'static str,
    rows: usize,
    sfc: bool,
    duplicates: bool,
    default_registry: bool,
) -> Case {
    Case {
        id,
        operation: Operation::PublicLinter,
        rows,
        dom: false,
        document: false,
        flags: false,
        duplicates,
        sfc,
        default_registry,
    }
}
pub const CASES: [Case; 16] = [
    view("index-empty", 0, false),
    view("index-merged-text", 1, false),
    view("index-headers-16", 16, false),
    view("index-mixed-128", 128, false),
    view("index-wide-2048", 2048, false),
    view("index-deep-64", 64, false),
    view("index-template-error", 1, false),
    view("index-dom-repair", 1, true),
    metadata("metadata-document-one", 1, true, false, false),
    metadata("metadata-full-17", 17, false, false, false),
    metadata("metadata-document-flags-17", 17, true, true, false),
    metadata("metadata-duplicate-128", 128, true, false, true),
    policy("ordinary-policy-template-16", 16, false, false, false),
    policy("ordinary-policy-sfc-128", 128, true, false, false),
    policy("ordinary-policy-duplicate-128", 128, false, true, false),
    policy("default-mixed-128", 128, false, false, true),
];
pub const MIXED: &str = "<main><template v-if='ok' key='if'><p>α&amp;{{ x }}β</p></template><template v-for='item in xs' :key='item.id'><span>{{ item }}</span></template><pre v-pre><template key='literal' :key='name'>{{ frozen }}</template></pre><i data-id='雪😀'/></main>";
pub const HEADER: &str = "<section data-id='雪😀'><template key='one'/><div v-pre><template :key='two' key='three'/></div></section>";
pub const POLICY: &str =
    "<section><p  id='雪😀'>A &amp; {{ who }} <b>B</b></p><template key='bad'/><img></section>";
impl Case {
    pub fn source(self) -> String {
        match self.id {
            "index-empty" => String::new(),
            "index-merged-text" => {
                "<main>α&amp;{{ x }}β<span data-x='雪😀'>tail</span></main>".into()
            }
            "index-headers-16" => HEADER.repeat(self.rows),
            "index-mixed-128" | "index-wide-2048" => MIXED.repeat(self.rows),
            "index-deep-64" => format!(
                "{}<pre v-pre><p>雪 {{{{ value }}}}</p></pre>{}",
                "<div>".repeat(self.rows),
                "</div>".repeat(self.rows)
            ),
            "index-template-error" => {
                "<div><b><p>x</b></p></div><template key='positive-tail'></template>".into()
            }
            "index-dom-repair" => "<p><div><template key='a'></template></div></p>".into(),
            _ if self.operation == Operation::RankedMetadata => "metadata-fixture".into(),
            _ => {
                let body = POLICY.repeat(self.rows);
                if self.sfc {
                    format!(
                        "<script setup>const note = '日本語😀';</script>\r\n<template>{body}</template>"
                    )
                } else {
                    body
                }
            }
        }
    }
    pub fn ids(self) -> Vec<usize> {
        (0..self.rows)
            .map(|i| {
                if self.duplicates {
                    (self.rows - i - 1) % 2
                } else {
                    i
                }
            })
            .collect()
    }
}
pub fn case(id: &str) -> Case {
    *CASES
        .iter()
        .find(|case| case.id == id)
        .expect("declared16-case id")
}
