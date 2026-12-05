use super::*;
use std::cell::{Cell, RefCell};

mod directive_callbacks;
mod directive_storage_tests;
mod reuse;

struct PhaseProbe {
    traversal: Cell<MarkupTraversal>,
    reads: RefCell<Vec<&'static str>>,
}

impl PhaseProbe {
    fn new(traversal: MarkupTraversal) -> Self {
        Self {
            traversal: Cell::new(traversal),
            reads: RefCell::new(Vec::new()),
        }
    }
}

impl MarkupRule for PhaseProbe {
    fn name(&self) -> &'static str {
        self.reads.borrow_mut().push("name");
        "test/jsx-phase"
    }
    fn traversal(&self) -> MarkupTraversal {
        self.reads.borrow_mut().push("traversal");
        self.traversal.replace(MarkupTraversal::Full)
    }
    fn requires_original_element_syntax(&self) -> bool {
        self.reads.borrow_mut().push("original-syntax");
        false
    }

    fn retains_original_jsx_template_phase(&self) -> bool {
        self.reads.borrow_mut().push("jsx-phase");
        true
    }
}

#[test]
fn document_phase_is_cached_after_existing_metadata_without_rereading_traversal() {
    let probe = PhaseProbe::new(MarkupTraversal::Document);
    let ranked = RankedMarkupRule::new(7, &probe);
    assert!(ranked.retains_original_jsx_template_phase());
    assert!(ranked.retains_original_jsx_template_phase());
    assert_eq!(ranked.name(), "test/jsx-phase");
    assert_eq!(ranked.rank(), 7);
    let entries = [ranked];
    let batch = MarkupRules::new(&entries);
    assert_eq!(batch.traversal(), MarkupTraversal::Document);
    assert_eq!(
        *probe.reads.borrow(),
        vec!["name", "traversal", "original-syntax", "jsx-phase"]
    );
}

#[test]
fn non_document_metadata_never_requests_a_jsx_template_phase() {
    let probe = PhaseProbe::new(MarkupTraversal::Full);
    let ranked = RankedMarkupRule::new(7, &probe);
    assert!(!ranked.retains_original_jsx_template_phase());
    assert!(!ranked.retains_original_jsx_template_phase());
    assert_eq!(
        *probe.reads.borrow(),
        vec!["name", "traversal", "original-syntax"]
    );
}

#[test]
fn listener_requirements_append_one_getter_read_and_are_cached_for_both_traversals() {
    struct ListenerProbe {
        original: PhaseProbe,
        listener: Cell<bool>,
    }

    impl MarkupRule for ListenerProbe {
        fn name(&self) -> &'static str {
            self.original.name()
        }

        fn traversal(&self) -> MarkupTraversal {
            self.original.traversal()
        }

        fn requires_original_element_syntax(&self) -> bool {
            self.original.requires_original_element_syntax()
        }

        fn retains_original_jsx_template_phase(&self) -> bool {
            self.original.retains_original_jsx_template_phase()
        }

        fn requires_original_listener_syntax(&self) -> bool {
            self.original.reads.borrow_mut().push("listener-syntax");
            self.listener.replace(false)
        }
    }

    for traversal in [MarkupTraversal::Document, MarkupTraversal::Full] {
        let probe = ListenerProbe {
            original: PhaseProbe::new(traversal),
            listener: Cell::new(true),
        };
        let ranked = RankedMarkupRule::new(0, &probe);
        assert!(ranked.requires_original_listener_syntax());
        assert!(ranked.requires_original_listener_syntax());
        assert!(ranked.requires_retained_jsx_syntax());
        let entries = [ranked];
        assert!(MarkupRules::new(&entries).requires_original_listener_syntax());
        let expected = match traversal {
            MarkupTraversal::Document => {
                vec![
                    "name",
                    "traversal",
                    "original-syntax",
                    "jsx-phase",
                    "listener-syntax",
                ]
            }
            _ => vec!["name", "traversal", "original-syntax", "listener-syntax"],
        };
        assert_eq!(*probe.original.reads.borrow(), expected);
    }
}

#[test]
fn an_explicit_requirement_packet_cannot_enable_the_template_phase_for_full_traversal() {
    struct ExplicitRequirements {
        reads: Cell<usize>,
    }

    impl MarkupRule for ExplicitRequirements {
        fn name(&self) -> &'static str {
            "test/explicit-requirements"
        }

        fn requires_original_element_syntax(&self) -> bool {
            panic!("the explicit declaration packet replaces the default getter path")
        }

        fn markup_requirements(
            &self,
            traversal: MarkupTraversal,
        ) -> super::super::MarkupRuleRequirements {
            assert_eq!(traversal, MarkupTraversal::Full);
            self.reads.set(self.reads.get() + 1);
            super::super::MarkupRuleRequirements {
                original_element_syntax: false,
                original_jsx_template_phase: true,
                original_listener_syntax: true,
            }
        }
    }

    let probe = ExplicitRequirements {
        reads: Cell::new(0),
    };
    let ranked = RankedMarkupRule::new(0, &probe);
    assert!(!ranked.retains_original_jsx_template_phase());
    assert!(ranked.requires_original_listener_syntax());
    assert!(!ranked.requires_original_element_syntax());
    assert_eq!(probe.reads.get(), 1);
}

std::thread_local! {
    static CONSTRUCTIONS: RefCell<Option<Vec<[usize; 6]>>> = const { RefCell::new(None) };
}

pub(super) fn record_construction(batch: &MarkupRules<'_>) {
    CONSTRUCTIONS.with_borrow_mut(|events| {
        if let Some(events) = events {
            events.push([
                batch
                    .elements_and_bindings()
                    .iter()
                    .map(|slice| slice.len())
                    .sum(),
                batch
                    .attributes_and_lists()
                    .iter()
                    .map(|slice| slice.len())
                    .sum(),
                batch.text_and_exits().iter().map(|slice| slice.len()).sum(),
                batch.interpolations().iter().map(|slice| slice.len()).sum(),
                batch.directives().iter().map(|slice| slice.len()).sum(),
                batch.conditionals().iter().map(|slice| slice.len()).sum(),
            ]);
        }
    });
}

fn observe_constructions<T>(run: impl FnOnce() -> T) -> (T, Vec<[usize; 6]>) {
    assert!(CONSTRUCTIONS.replace(Some(Vec::new())).is_none());
    let result = run();
    (result, CONSTRUCTIONS.take().unwrap_or_default())
}
