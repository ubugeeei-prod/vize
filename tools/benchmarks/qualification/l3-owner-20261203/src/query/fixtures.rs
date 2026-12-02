use serde_json::{Value, json};
use std::sync::Arc;

pub const Q1: &str = "<!--🧭-->\r\n<script src='outside.ts'></script>\r\n<template><!--🦀-->\r\n<div v-if='ready && open'>雪</div></template>";
pub const PHASES: [&str; 7] = [
    "fresh-document",
    "same-Arc",
    "equal-new-Arc",
    "prefix-only",
    "body-edit",
    "damage-and-repair",
    "lifecycle",
];
pub const HOST_PHASES: [&str; 5] = [
    "fresh-document",
    "same-Arc",
    "prefix-only",
    "body-edit",
    "lifecycle",
];
pub const ORIGINAL_PHASES: [&str; 3] = [
    "original-query",
    "original+warning",
    "published-original+warning",
];
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Family {
    Small,
    Width64,
    Branch12,
}
impl Family {
    pub fn name(self) -> &'static str {
        match self {
            Self::Small => "small",
            Self::Width64 => "width64",
            Self::Branch12 => "branch12",
        }
    }
    pub fn body(self) -> String {
        match self {
            Self::Small => "<p v-if='a && b'>雪</p>".to_owned(),
            Self::Width64 => "<p v-if='a && b' class='x'>雪</p>".repeat(64),
            Self::Branch12 => {
                "<section v-if='a'><b v-for='item in xs'>{{item}}</b></section>".repeat(12)
            }
        }
    }
    pub fn from_name(name: &str) -> Self {
        match name {
            "small" => Self::Small,
            "width64" => Self::Width64,
            "branch12" => Self::Branch12,
            _ => panic!("unlisted query family"),
        }
    }
}
pub fn warning_source(width: usize) -> String {
    let body = "<p v-if=\"a &amp;&amp; (b ? c : d)\">雪</p>".repeat(width);
    format!(
        "<!--🧭-->\r\n<script src='outside.ts'></script>\r\n<template lang='html'>{body}</template>"
    )
}
pub struct Sources {
    pub snapshots: [Arc<String>; 5],
}
impl Sources {
    pub fn new(family: Family) -> Self {
        let base = format!(
            "<script src='old.ts'></script><template>{}</template>",
            family.body()
        );
        let equal = base.clone();
        let prefix = format!("<!--🧭-->\r\n{base}");
        let edited = base
            .replace("a && b", "ready || done")
            .replace("v-if='a'", "v-if='ready && b'");
        let damaged = base
            .replace("v-if='a && b'", ":x=")
            .replace("v-if='a'", ":x=");
        assert_ne!(base, edited);
        assert_ne!(base, damaged);
        Self {
            snapshots: [
                Arc::new(base),
                Arc::new(equal),
                Arc::new(prefix),
                Arc::new(edited),
                Arc::new(damaged),
            ],
        }
    }
    pub fn wire(&self) -> Value {
        json!({"base":self.snapshots[0].as_str(),"equal":self.snapshots[1].as_str(),"prefix":self.snapshots[2].as_str(),"edited":self.snapshots[3].as_str(),"damaged":self.snapshots[4].as_str(),"distinct_base_equal_owners":!Arc::ptr_eq(&self.snapshots[0],&self.snapshots[1])})
    }
}
#[derive(Clone, Copy)]
pub struct Sequence {
    pub ids: [usize; 7],
    pub len: usize,
}
impl Sequence {
    pub fn for_phase(phase: &str, iteration: u64) -> Self {
        let alternating = iteration % 2 == 0;
        match phase {
            "fresh-document" | "same-Arc" => Self {
                ids: [0; 7],
                len: 1,
            },
            "equal-new-Arc" => Self {
                ids: [if alternating { 1 } else { 0 }; 7],
                len: 1,
            },
            "prefix-only" => Self {
                ids: [if alternating { 2 } else { 0 }; 7],
                len: 1,
            },
            "body-edit" => Self {
                ids: [if alternating { 3 } else { 0 }; 7],
                len: 1,
            },
            "damage-and-repair" => Self {
                ids: [if alternating { 4 } else { 0 }; 7],
                len: 1,
            },
            "lifecycle" => Self {
                ids: [0, 0, 1, 2, 3, 4, 0],
                len: 7,
            },
            _ => panic!("unlisted query phase"),
        }
    }
    pub fn slice(&self) -> &[usize] {
        &self.ids[..self.len]
    }
    pub fn last(self) -> usize {
        self.ids[self.len - 1]
    }
}
