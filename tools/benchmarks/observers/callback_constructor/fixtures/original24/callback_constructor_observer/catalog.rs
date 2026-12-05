//! Declared public-rule distributions, identical on both pointer widths.
use serde::Serialize;
use vize_patina::markup::MarkupTraversal;

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Mode {
    Full,
    Elements,
    ElementsAndText,
    ElementsAndInterpolations,
    ElementsAndDirectives,
    Bindings,
    Directives,
    AttributesAndLists,
    Batch,
    BatchWithConditionals,
    Document,
}

impl Mode {
    pub const ALL: [Self; 11] = [
        Self::Full,
        Self::Elements,
        Self::ElementsAndText,
        Self::ElementsAndInterpolations,
        Self::ElementsAndDirectives,
        Self::Bindings,
        Self::Directives,
        Self::AttributesAndLists,
        Self::Batch,
        Self::BatchWithConditionals,
        Self::Document,
    ];

    pub fn traversal(self) -> MarkupTraversal {
        match self {
            Self::Full => MarkupTraversal::Full,
            Self::Elements => MarkupTraversal::Elements,
            Self::ElementsAndText => MarkupTraversal::ElementsAndText,
            Self::ElementsAndInterpolations => MarkupTraversal::ElementsAndInterpolations,
            Self::ElementsAndDirectives => MarkupTraversal::ElementsAndDirectives,
            Self::Bindings => MarkupTraversal::Bindings,
            Self::Directives => MarkupTraversal::Directives,
            Self::AttributesAndLists => MarkupTraversal::AttributesAndLists,
            Self::Batch => MarkupTraversal::Batch,
            Self::BatchWithConditionals => MarkupTraversal::BatchWithConditionals,
            Self::Document => MarkupTraversal::Document,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Full => "full",
            Self::Elements => "elements",
            Self::ElementsAndText => "elements-text",
            Self::ElementsAndInterpolations => "elements-interpolations",
            Self::ElementsAndDirectives => "elements-directives",
            Self::Bindings => "bindings",
            Self::Directives => "directives",
            Self::AttributesAndLists => "attributes-lists",
            Self::Batch => "batch",
            Self::BatchWithConditionals => "batch-conditionals",
            Self::Document => "document",
        }
    }

    /// Catalog declaration only. Capture derives expected hooks independently
    /// from complete ordinary public single-rule visits, never these rows.
    pub fn buckets(self) -> [usize; 6] {
        match self {
            Self::Full | Self::BatchWithConditionals => [1, 1, 1, 1, 1, 1],
            Self::Batch => [1, 1, 1, 1, 1, 0],
            Self::Elements | Self::Bindings => [1, 0, 0, 0, 0, 0],
            Self::ElementsAndText => [1, 0, 1, 0, 0, 0],
            Self::ElementsAndInterpolations => [1, 0, 0, 1, 0, 0],
            Self::ElementsAndDirectives => [1, 0, 0, 0, 1, 0],
            Self::Directives => [0, 0, 0, 0, 1, 0],
            Self::AttributesAndLists => [0, 1, 0, 0, 0, 0],
            Self::Document => [0; 6],
        }
    }
}

#[derive(Clone, Serialize)]
pub struct Group {
    pub mode: Mode,
    pub count: usize,
}

#[derive(Clone, Serialize)]
pub struct Case {
    pub id: String,
    pub groups: Vec<Group>,
    pub repeat_first_instance: usize,
    pub original_element: bool,
    pub original_listener: bool,
    pub warmups: usize,
    pub construct_iterations: usize,
    pub callback_iterations: usize,
}

impl Case {
    pub fn modes(&self) -> Vec<Mode> {
        self.groups
            .iter()
            .flat_map(|group| std::iter::repeat_n(group.mode, group.count))
            .collect()
    }
    pub fn iterations(&self, operation: &str) -> usize {
        match operation {
            "construct" => self.construct_iterations,
            "callbacks" => self.callback_iterations,
            _ => panic!("unknown operation"),
        }
    }
}

pub fn catalog() -> Vec<Case> {
    let mut cases = Vec::new();
    let mut add = |id: String, groups: Vec<(Mode, usize)>, repeats, flags| {
        let entries = groups.iter().map(|(_, count)| *count).sum::<usize>() + repeats;
        cases.push(Case {
            id,
            groups: groups
                .into_iter()
                .map(|(mode, count)| Group { mode, count })
                .collect(),
            repeat_first_instance: repeats,
            original_element: flags,
            original_listener: flags,
            warmups: 3,
            construct_iterations: if entries > 10_000 { 16 } else { 512 },
            callback_iterations: if entries > 10_000 { 2 } else { 64 },
        });
    };
    add("empty".into(), vec![], 0, false);
    add("document-17".into(), vec![(Mode::Document, 17)], 0, false);
    add("full-1".into(), vec![(Mode::Full, 1)], 0, false);
    for mode in Mode::ALL {
        add(
            format!("traversal-{}-17", mode.name()),
            vec![(mode, 17)],
            0,
            false,
        );
    }
    for extra in 1..=3 {
        add(
            format!("memberships-{}", 102 + extra),
            vec![(Mode::Full, 17), (Mode::Directives, extra)],
            0,
            false,
        );
    }
    add(
        "e64-d50".into(),
        vec![(Mode::Elements, 64), (Mode::Directives, 50)],
        0,
        false,
    );
    add(
        "all-traversals-duplicates".into(),
        Mode::ALL.into_iter().map(|mode| (mode, 2)).collect(),
        2,
        false,
    );
    add(
        "flags-memberships-104".into(),
        vec![(Mode::Full, 17), (Mode::Directives, 2)],
        0,
        true,
    );
    add(
        "full-10923-total-wide-only".into(),
        vec![(Mode::Full, 10_923)],
        0,
        false,
    );
    add(
        "full-13108-boundary-wide".into(),
        vec![(Mode::Full, 13_108)],
        0,
        false,
    );
    add(
        "elements-65536-boundary-wide".into(),
        vec![(Mode::Elements, 65_536)],
        0,
        false,
    );
    add(
        "mixed-boundary-wide".into(),
        vec![
            (Mode::Elements, 32_768),
            (Mode::Directives, 32_768),
            (Mode::AttributesAndLists, 9),
            (Mode::ElementsAndText, 9),
            (Mode::ElementsAndInterpolations, 9),
            (Mode::Full, 3),
        ],
        0,
        false,
    );
    assert_eq!(cases.len(), 24);
    cases
}
