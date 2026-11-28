//! Temporary, non-acceptance capture of the stage workspace's real setup observations.

use std::path::Path;

use sha2::{Digest, Sha256};

use super::vue_setup::{observe, slice};

const FILES: &[&str] = &[
    "all-layers.vue",
    "dump-view.vue",
    "output-view.vue",
    "pane-resizer.vue",
    "stage-playground.vue",
    "stage-rail.vue",
    "surface-view.vue",
    "trace-links.vue",
    "workbench-layers-styles.vue",
    "workbench-styles.vue",
];

pub fn capture_actual_stage_workspace_setup_observations() {
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
    let mut sources = Vec::new();
    for file in FILES {
        let path = std::path::PathBuf::from("playground/src/features/stages").join(file);
        let source = std::fs::read_to_string(root.join(&path)).expect("exact stage source");
        sources.push((path, source, false));
    }
    for (file, source) in [
        (
            "dump-view.vue",
            include_str!("vue_setup_stage_capture/dump-view.vue.txt"),
        ),
        (
            "output-view.vue",
            include_str!("vue_setup_stage_capture/output-view.vue.txt"),
        ),
        (
            "stage-playground.vue",
            include_str!("vue_setup_stage_capture/stage-playground.vue.txt"),
        ),
        (
            "stage-rail.vue",
            include_str!("vue_setup_stage_capture/stage-rail.vue.txt"),
        ),
    ] {
        let path = std::path::PathBuf::from("playground/src/features/stages").join(file);
        sources.push((path, source.to_owned(), true));
    }
    let mut admitted = 0;
    for (path, source, predecessor) in sources {
        let mut sha256 = vize_l0::String::default();
        for byte in Sha256::digest(source.as_bytes()) {
            use std::fmt::Write;
            write!(&mut sha256, "{byte:02x}").expect("digest hex");
        }
        let Some((content, base, Ok(facts))) = observe(&source) else {
            eprintln!(
                "stage-setup-observation: {}",
                serde_json::json!({
                    "path":path,"sha256":sha256.as_str(),"admitted":false,"predecessor":predecessor,
                    "refusal":refusal_stage(&source).as_str()
                })
            );
            continue;
        };
        admitted += 1;
        let oracle = vize_croquis::script_parser::parse_script_setup(&content);
        let bindings: Vec<_> = facts
            .bindings()
            .iter()
            .map(|binding| {
                let name = slice(&content, base, binding.name).expect("actual binding name");
                let expected = oracle.bindings.get(&name).and_then(crate::croquis_kind);
                let native = if facts.props_destructure().and_then(|props| props.rest)
                    == Some(binding.name)
                {
                    vize_l2::framework::vue::SetupBindingKind::Props
                } else {
                    crate::croquis_view(binding.kind)
                };
                let reactive = oracle
                    .reactivity
                    .sources()
                    .iter()
                    .rev()
                    .find(|source| source.name == name)
                    .map(|source| source.kind);
                serde_json::json!({
                    "name":name.as_str(),"native":vize_l0::cstr!("{:?}",Some(native)).as_str(),
                    "oracle":vize_l0::cstr!("{expected:?}").as_str(),
                    "nativeReactive":vize_l0::cstr!("{:?}",binding.source).as_str(),
                    "oracleReactive":vize_l0::cstr!("{reactive:?}").as_str()
                })
            })
            .collect();
        eprintln!(
            "stage-setup-observation: {}",
            serde_json::json!({
                "path":path,"sha256":sha256.as_str(),"admitted":true,"bindings":bindings,
                "predecessor":predecessor
            })
        );
    }
    assert!(
        admitted > 0,
        "the capture must execute the real setup observer"
    );
}

fn refusal_stage(source: &str) -> vize_l0::String {
    use vize_l0::{
        Allocator,
        config::{VueDialect, VueVersion},
    };
    use vize_l1::{
        container::{Vue, vue::DescriptorOptions},
        embed::{
            EmbedSource,
            syntax::{ProgramOptions, parse_program_once},
        },
        markup::SurfaceParseOptions,
    };
    use vize_l2::{
        framework::vue::SetupObserver,
        lang::js::{L2IrProducer, ProgramInput, ProgramScope},
    };
    let arena = Allocator::default();
    let descriptor = Vue.observe_descriptor(
        &arena,
        source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let Ok(view) = descriptor.admitted() else {
        return "descriptor refused".into();
    };
    let Some(script) = view.setup() else {
        return "no setup script".into();
    };
    let block = script.block();
    let Ok(embed) = EmbedSource::authored(source, block.span()) else {
        return "authored embed refused".into();
    };
    let syntax = parse_program_once(&arena, embed, ProgramOptions::module(script.lang()));
    let Some(admitted) = syntax.admitted_program() else {
        return "program syntax refused".into();
    };
    let Ok(mut producer) = L2IrProducer::new(&arena, descriptor.source()) else {
        return "producer source refused".into();
    };
    let Ok(input) = ProgramInput::checked(admitted, block, script.container_index()) else {
        return "program input refused".into();
    };
    let mut observer = SetupObserver::new();
    if let Err(refusal) = producer.program_observed(input, ProgramScope::Nested, &mut observer) {
        return vize_l0::cstr!("L2 producer refused: {refusal:?}");
    }
    match observer.finish() {
        Ok(_) => "replay admitted".into(),
        Err(refusal) => vize_l0::cstr!("setup observer refused: {refusal:?}"),
    }
}
