//! Complete independent callback witnesses, separate from timed processes.
use crate::{
    catalog::{Case, Mode},
    probe::{self, Event, Hook, Probe, Sink, Summary},
};
use serde_json::{Value, json};
use std::{
    fs::{self, File},
    io::{BufWriter, Write},
    path::Path,
};
use vize_l0::Allocator;
use vize_patina::{
    LintContext,
    ir::TemplateSyntax,
    markup::{MarkupContext, MarkupDocument, MarkupRule, MarkupRules},
};

pub fn plan(case: &Case) -> Value {
    let modes = case.modes();
    let ids = probe::entries(modes.len(), case.repeat_first_instance);
    let mut buckets = [0usize; 6];
    for id in &ids {
        for (total, part) in buckets
            .iter_mut()
            .zip(modes.get(*id).expect("declared mode").buckets())
        {
            *total += part;
        }
    }
    let mut cumulative = 0;
    let first_five: Vec<_> = buckets
        .iter()
        .take(5)
        .map(|count| {
            cumulative += count;
            cumulative
        })
        .collect();
    let corrected: Vec<_> = modes
        .iter()
        .filter(|mode| matches!(mode, Mode::Batch | Mode::BatchWithConditionals))
        .map(|mode| mode.name())
        .collect::<std::collections::BTreeSet<_>>()
        .into_iter()
        .collect();
    json!({"case":case,"entries":ids.len(),"unique_instances":modes.len(),"duplicate_instances":ids.len()-modes.len(),
        "rank_modulus":5,"slice_order":"reverse-instance-order-then-repeat-first",
        "bucket_lengths":buckets,"first_five_ends":first_five,"total_memberships":buckets.iter().sum::<usize>(),
        "functional_correction_modes":corrected})
}

pub fn exe() -> String {
    std::env::current_exe()
        .expect("observer executable")
        .canonicalize()
        .expect("canonical executable")
        .to_string_lossy()
        .into_owned()
}

fn write_json(path: &Path, value: &impl serde::Serialize) {
    let mut writer = BufWriter::new(File::create(path).expect("create witness artifact"));
    serde_json::to_writer(&mut writer, value).expect("retain complete witness artifact");
    writer.flush().expect("flush complete witness artifact");
}

fn summary(events: &[Event]) -> Summary {
    let mut result = Summary::default();
    for event in events {
        result.append(*event);
    }
    result
}

fn hook_counts(events: &[Event]) -> Vec<usize> {
    Hook::ALL
        .into_iter()
        .map(|hook| events.iter().filter(|event| event.hook == hook).count())
        .collect()
}

fn validate_ranges(events: &[Event]) {
    for event in events {
        assert!(event.start <= event.end);
        assert!(
            probe::SOURCE
                .get(event.start as usize..event.end as usize)
                .is_some(),
            "invalid authored Unicode byte span: {event:?}"
        );
        assert!((event.owner as usize) <= probe::SOURCE.len());
        assert!(probe::SOURCE.is_char_boundary(event.owner as usize));
    }
}

fn patterns<'a>(document: &MarkupDocument<'a>, arena: &'a Allocator) -> Vec<(Mode, Vec<Event>)> {
    Mode::ALL
        .into_iter()
        .map(|mode| {
            let sink = Sink::default();
            sink.reset(true);
            let rule = Probe {
                id: 0,
                mode,
                original_element: false,
                original_listener: false,
                sink: &sink,
            };
            let mut lint = LintContext::new(arena, probe::SOURCE, "CallbackObserver.vue");
            document.visit_with(&rule, &mut MarkupContext::new(&mut lint, document));
            assert!(
                lint.diagnostics().is_empty(),
                "ordinary observer visitor must not refuse its source"
            );
            let events = sink.events.into_inner();
            validate_ranges(&events);
            (mode, events)
        })
        .collect()
}

fn expected(pool: &[Probe<'_>], ids: &[usize], patterns: &[(Mode, Vec<Event>)]) -> Vec<Event> {
    let full = &patterns
        .iter()
        .find(|(mode, _)| matches!(mode, Mode::Full))
        .expect("full reference")
        .1;
    for hook in Hook::ALL {
        assert!(
            full.iter().any(|event| event.hook == hook),
            "fixture misses {hook:?}"
        );
    }
    // Preserve the existing batched contract: one rule's element and binding
    // callbacks are adjacent; attributes follow all rules' element groups.
    let mut groups: Vec<Vec<Event>> = Vec::new();
    for event in full {
        if event.hook == Hook::Binding
            && let Some(group) = groups.iter_mut().rev().find(|group| {
                group
                    .first()
                    .is_some_and(|head| head.hook == Hook::Element && head.owner == event.owner)
            })
        {
            group.push(*event);
        } else {
            groups.push(vec![*event]);
        }
    }
    let mut expected = Vec::new();
    for group in &groups {
        for id in ids {
            let rule = pool.get(*id).expect("actual instance");
            let observed = &patterns
                .iter()
                .find(|(mode, _)| mode.name() == rule.mode.name())
                .expect("ordinary traversal reference")
                .1;
            for event in group {
                if observed.contains(event) {
                    expected.push(Event {
                        rule: *id,
                        ..*event
                    });
                }
            }
        }
    }
    expected
}

pub fn capture(case: &Case, destination: &Path) -> Value {
    assert!(destination.is_dir(), "capture destination must exist");
    assert!(
        fs::read_dir(destination)
            .expect("capture directory")
            .next()
            .is_none(),
        "capture destination must be empty"
    );
    fs::write(destination.join("source.txt"), probe::SOURCE).expect("exact authored source");
    let arena = Allocator::new();
    let (root, errors) = vize_armature::Parser::new(&arena, probe::SOURCE).parse();
    assert!(
        errors.is_empty(),
        "observer fixture must parse cleanly: {errors:?}"
    );
    let document = MarkupDocument::new(&root, TemplateSyntax::Vue);
    let references = patterns(&document, &arena);
    write_json(&destination.join("individual.packet"), &references);
    let sink = Sink::default();
    let pool = probe::pool(case, &sink);
    let ids = probe::entries(pool.len(), case.repeat_first_instance);
    write_json(
        &destination.join("registry.json"),
        &ids.iter()
            .map(|id| (*id, id % 5, pool.get(*id).expect("actual instance").mode))
            .collect::<Vec<_>>(),
    );
    // Positive admission is witnessed by the independent public visits.
    // These observations also authenticate the declared wide-boundary cases.
    let mut observed_buckets = [0usize; 6];
    for id in &ids {
        let mode = pool.get(*id).expect("actual instance").mode;
        let observed = &references
            .iter()
            .find(|(candidate, _)| candidate.name() == mode.name())
            .expect("ordinary reference for every declared mode")
            .1;
        let has = |hook| observed.iter().any(|event| event.hook == hook);
        let memberships = [
            has(Hook::Element) || has(Hook::Binding),
            has(Hook::Attributes) || has(Hook::List),
            has(Hook::Text) || has(Hook::Exit),
            has(Hook::Interpolation),
            has(Hook::Directive),
            has(Hook::Conditional),
        ];
        for (total, admitted) in observed_buckets.iter_mut().zip(memberships) {
            *total += usize::from(admitted);
        }
    }
    assert_eq!(json!(observed_buckets), plan(case)["bucket_lengths"]);
    let expected = expected(&pool, &ids, &references);
    validate_ranges(&expected);
    write_json(&destination.join("reference.packet"), &expected);
    let ranked = probe::ranked(&pool, &ids);
    let mut observed_summary = Summary::default();
    let mut observed_counts = Vec::new();
    let mut parity = true;
    let mut repeat_matches = true;
    let mut legacy_gap = false;
    let mut previous = Vec::new();
    for file in ["cold.packet", "repeat.packet"] {
        sink.reset(true);
        let batch = MarkupRules::new(&ranked);
        assert_eq!(batch.is_empty(), ranked.is_empty());
        assert_eq!(
            batch.requires_original_element_syntax(),
            case.original_element && !ranked.is_empty()
        );
        assert_eq!(
            batch.requires_original_listener_syntax(),
            case.original_listener && !ranked.is_empty()
        );
        let mut lint = LintContext::new(&arena, probe::SOURCE, "CallbackObserver.vue");
        document.visit_with(&batch, &mut MarkupContext::new(&mut lint, &document));
        assert!(
            lint.diagnostics().is_empty(),
            "batched observer must not refuse original source"
        );
        let actual = sink.events.take();
        validate_ranges(&actual);
        write_json(&destination.join(file), &actual);
        parity &= actual == expected;
        if file == "cold.packet" {
            observed_summary = summary(&actual);
            observed_counts = hook_counts(&actual);
            let without_missing: Vec<_> = expected
                .iter()
                .copied()
                .filter(|event| {
                    !(event.hook == Hook::Element
                        && matches!(
                            pool.get(event.rule).expect("recorded instance").mode,
                            Mode::Batch | Mode::BatchWithConditionals
                        ))
                })
                .collect();
            legacy_gap = actual != expected && actual == without_missing;
            previous = actual;
        } else {
            repeat_matches = actual == previous;
        }
    }
    let status = if !repeat_matches {
        "repeat-mismatch"
    } else if parity {
        "complete"
    } else if legacy_gap {
        "legacy-missing-batch-elements"
    } else {
        "independent-reference-mismatch"
    };
    let witness = json!({"schema":1,"command":"capture","case_id":case.id,"pointer_bits":usize::BITS,
        "executable":exe(),"plan":plan(case),"status":status,"parity":parity&&repeat_matches,
        "parser_clean":true,"hook_order":Hook::ALL,"expected":summary(&expected),"observed":observed_summary,
        "expected_hook_counts":hook_counts(&expected),"observed_hook_counts":observed_counts,
        "repeat_matches":repeat_matches});
    write_json(&destination.join("witness.json"), &witness);
    witness
}

pub fn load(case: &Case, path: &Path) -> Value {
    let bytes =
        fs::read(path.join("witness.json")).expect("capture witness required before observation");
    assert!(
        bytes.len() < 16_384,
        "only the small witness belongs in timing/RSS processes"
    );
    let witness: Value = serde_json::from_slice(&bytes).expect("valid capture witness");
    assert_eq!(witness["schema"], 1);
    assert_eq!(witness["command"], "capture");
    assert_eq!(witness["pointer_bits"], usize::BITS);
    assert_eq!(witness["case_id"], case.id);
    assert_eq!(witness["executable"], exe());
    assert_eq!(witness["plan"], plan(case));
    assert_eq!(
        fs::read(path.join("source.txt")).expect("capture source"),
        probe::SOURCE.as_bytes()
    );
    assert_eq!(witness["parser_clean"], true);
    assert_eq!(witness["repeat_matches"], true);
    let status = witness["status"].as_str().expect("capture status");
    assert!(
        matches!(status, "complete" | "legacy-missing-batch-elements"),
        "unclassified functional failure cannot produce measurements"
    );
    let expected: Summary = serde_json::from_value(witness["expected"].clone())
        .expect("expected callback count/checksum");
    assert_eq!(expected.count == 0, case.modes().is_empty());
    if status == "complete" {
        assert_eq!(witness["parity"], true);
        assert_eq!(witness["expected"], witness["observed"]);
    } else {
        assert_eq!(witness["parity"], false);
        assert!(
            witness["plan"]["functional_correction_modes"]
                .as_array()
                .expect("correction modes")
                .len()
                > 0
        );
    }
    witness
}
