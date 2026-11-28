use super::*;
use davinci_harness::{alloc, paired::assert_calibrated_paired_time};
use std::{fmt::Write, hint::black_box};

fn observe_native<'a>(arena: &'a Allocator, source: &'a str) -> NativeSfcObservation<'a> {
    vize_l1_to_l2::native_file::lower_sfc_native(
        arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    )
}

#[test]
#[ignore = "paired complete action packets for an already requested canonical setup owner"]
fn original_setup_action_resources() {
    alloc::mark_installed();
    let state = ServerState::new();
    // Directory indexing is unavailable on an untitled document. Both arms
    // still execute the actual declared-name check and complete action renderers.
    let uri = Url::parse("untitled:SetupActions.vue").unwrap();
    for lang in ["js", "ts"] {
        for count in [1, 8, 32, 128] {
            let mut source = format!("<script setup lang='{lang}'>import {{ref}} from 'vue';\n");
            for index in 0..count {
                writeln!(source, "const count{index}=ref({index});").unwrap();
            }
            source.push_str("count0; count0.value;</script><template><span/></template>");
            for (name, offset) in [
                ("wrap", source.find("count0; count0").unwrap() + 3),
                (
                    "unwrap",
                    source.find("count0.value").unwrap() + "count0.va".len(),
                ),
            ] {
                let ctx = IdeContext::testing(&state, &uri, offset, source.clone());
                let arena = Allocator::default();
                let owner = produce(&arena, &ctx.content).unwrap();
                compare(&ctx, &owner);
                let (line, character) = crate::ide::offset_to_position(&ctx.content, offset);
                let at = Position::new(line, character);
                let range = Range::new(at, at);
                let read = |shared, owner: &VueL2Ir<'_>| {
                    if shared {
                        black_box(
                            CodeActionService::code_actions_with_setup_products(
                                black_box(&ctx),
                                range,
                                black_box(owner),
                            )
                            .unwrap(),
                        );
                    } else {
                        black_box(CodeActionService::code_actions(black_box(&ctx), range));
                    }
                };
                for cold in [false, true] {
                    let run = |shared| {
                        if cold {
                            // Both arms request the same original L1 Programs
                            // and canonical setup facts. This phase establishes
                            // the cost for callers that already need that owner.
                            let arena = Allocator::default();
                            let owner = produce(&arena, black_box(&ctx.content)).unwrap();
                            read(shared, black_box(&owner));
                        } else {
                            read(shared, &owner);
                        }
                    };
                    let old = alloc::measure(|| run(false)).unwrap();
                    let new = alloc::measure(|| run(true)).unwrap();
                    eprintln!(
                        "setup_action_heap lang={lang} count={count} action={name} cold={cold} calls={}/{} peak={}/{}",
                        old.calls, new.calls, old.peak_bytes_over_start, new.peak_bytes_over_start
                    );
                    assert!(
                        new.calls <= old.calls
                            && new.peak_bytes_over_start <= old.peak_bytes_over_start
                    );
                    assert_calibrated_paired_time(
                        &format!("setup actions {lang}-{count} {name} cold={cold}"),
                        8,
                        run,
                    );
                }
            }
        }
    }
}

#[test]
#[ignore = "paired complete actions with actual native Programs prepared or observed in both arms"]
fn native_setup_action_resources() {
    alloc::mark_installed();
    let state = ServerState::new();
    let uri = Url::parse("untitled:NativeSetupActions.vue").unwrap();
    for lang in ["js", "ts"] {
        for count in [1, 8, 32, 128] {
            let mut source = format!("<script setup lang='{lang}'>import {{ref}} from 'vue';\n");
            for index in 0..count {
                writeln!(source, "const count{index}=ref({index});").unwrap();
            }
            source.push_str("count0; count0.value;</script><template><span/></template>");
            for (name, offset) in [
                ("wrap", source.find("count0; count0").unwrap() + 3),
                (
                    "unwrap",
                    source.find("count0.value").unwrap() + "count0.va".len(),
                ),
            ] {
                let ctx = IdeContext::testing(&state, &uri, offset, source.clone());
                let native_arena = Allocator::default();
                let original = observe_native(&native_arena, &ctx.content);
                assert!(original.admitted().is_none());
                let (line, character) = crate::ide::offset_to_position(&ctx.content, offset);
                let at = Position::new(line, character);
                let range = Range::new(at, at);
                let read = |joined, original: &NativeSfcObservation<'_>| {
                    if joined {
                        let query_arena = Allocator::default();
                        CodeActionService::code_actions_with_native_setup(
                            black_box(&ctx),
                            range,
                            &query_arena,
                            black_box(original),
                        )
                        .unwrap()
                    } else {
                        CodeActionService::code_actions(black_box(&ctx), range)
                    }
                };
                assert_eq!(
                    serde_json::to_value(read(true, &original)).unwrap(),
                    serde_json::to_value(read(false, &original)).unwrap()
                );
                for cold in [false, true] {
                    let run = |joined| {
                        if cold {
                            let native_arena = Allocator::default();
                            let original = observe_native(&native_arena, &ctx.content);
                            black_box(read(joined, black_box(&original)));
                        } else {
                            black_box(read(joined, &original));
                        }
                    };
                    let old = alloc::measure(|| run(false)).unwrap();
                    let new = alloc::measure(|| run(true)).unwrap();
                    eprintln!(
                        "native_setup_action_heap lang={lang} count={count} action={name} cold={cold} calls={}/{} peak={}/{}",
                        old.calls, new.calls, old.peak_bytes_over_start, new.peak_bytes_over_start
                    );
                    assert!(
                        new.calls <= old.calls
                            && new.peak_bytes_over_start <= old.peak_bytes_over_start
                    );
                    assert_calibrated_paired_time(
                        &format!("native setup actions {lang}-{count} {name} cold={cold}"),
                        8,
                        run,
                    );
                }
            }
        }
    }
}
