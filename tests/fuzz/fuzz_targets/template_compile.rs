#![no_main]

// Vue template → render IR fuzz target.
//
// Drives `vize_compiler_vdom::compile_template` (parse + VDOM codegen)
// with arbitrary UTF-8 input. Compile errors are returned in the
// `Vec<CompilerError>` channel; a panic here means the template pipeline lost
// invariants on adversarial input.
//
// The corpus is seeded from the `<template>` blocks of repository .vue
// fixtures by `.x/ci/commands/fuzz/seed-corpus.ts`.
use libfuzzer_sys::fuzz_target;
use vize_compiler_vdom::compile_template;
use vize_shared_lib::Allocator;

fuzz_target!(|data: &[u8]| {
    let Ok(source) = std::str::from_utf8(data) else {
        return;
    };
    let allocator = Allocator::new();
    let _ = compile_template(&allocator, source);
});
