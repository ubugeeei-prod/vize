//! Temporary complete observations; this diagnostic module never enters the PR.
use super::super::{Case, observe, relocate, write_project};
use sha2::{Digest, Sha256};
use std::{fs, path::PathBuf};

fn sha(bytes: &[u8]) -> std::string::String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn prove_current_mode_code(output: &std::path::Path) {
    use vize_atelier_sfc::{
        BindingType, PropsDestructure, SfcCompileOptions, SfcParseOptions, compile_sfc, parse_sfc,
    };
    let mut packets = Vec::new();
    for (source, mode) in [
        (
            "<script setup lang=\"ts\">const { count } = withDefaults(defineProps<{count?:number}>(), {count:1});</script><template>{{ count }}</template>",
            PropsDestructure::Error,
        ),
        (
            "<script setup lang=\"ts\">const { count } = (defineProps)<{count:number}>();</script><template>{{ count }}</template>",
            PropsDestructure::False,
        ),
    ] {
        let descriptor = parse_sfc(source, SfcParseOptions::default()).unwrap();
        let mut options = SfcCompileOptions::default();
        options.script.props_destructure = mode;
        let first = compile_sfc(&descriptor, options.clone()).unwrap();
        let repeat = compile_sfc(&descriptor, options).unwrap();
        assert_eq!(
            first.bindings.as_ref().unwrap().bindings.get("count"),
            Some(&BindingType::SetupConst)
        );
        assert_eq!(first.map, None);
        let captures: Vec<_> = first
            .code
            .lines()
            .map(str::trim)
            .filter(|line| line.starts_with("const { count"))
            .collect();
        assert_eq!(captures, ["const { count } = __props;"]);
        let first = format!("{first:#?}");
        let repeat = format!("{repeat:#?}");
        assert_eq!(first, repeat);
        packets.push(serde_json::json!({"source":source,"mode":format!("{mode:?}"),"first":first,"repeat":repeat}));
    }
    fs::write(
        output.join("known-fix-controls.json"),
        serde_json::to_vec_pretty(&packets).unwrap(),
    )
    .unwrap();
}

#[test]
fn capture_complete_history_packets() -> Result<(), Box<dyn std::error::Error>> {
    let output = PathBuf::from(std::env::var("PROPS_CAPTURE_DIR")?).join("history");
    for folder in ["original", "first", "repeat", "raw-first", "raw-repeat"] {
        fs::create_dir_all(output.join(folder))?;
    }
    prove_current_mode_code(&output);
    let manifest = include_bytes!("../fixtures/compile-history/cases.json");
    fs::write(output.join("cases.original.json"), manifest)?;
    let cases: Vec<Case> = serde_json::from_slice(manifest)?;
    assert_eq!(cases.len(), 1810);
    let mut index = Vec::new();
    for case in cases {
        assert_eq!(case.history.len(), 40);
        assert!(
            case.id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        );
        let project = (!case.files.is_empty())
            .then(|| write_project(&case))
            .transpose()?;
        let root = project.as_ref().map(|project| project.path());
        let first = observe(&case, root)?;
        let first_bytes = relocate(format!("{case:#?}\n{first:#?}"), root)?;
        let repeat = observe(&case, root)?;
        let repeat_bytes = relocate(format!("{case:#?}\n{repeat:#?}"), root)?;
        assert_eq!(first_bytes, repeat_bytes, "{} complete repeat", case.id);
        let snapshot = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("tests/snapshots")
            .join(format!("compile_history__{}.snap", case.id));
        let original = fs::read(&snapshot)?;
        let original_text = std::str::from_utf8(&original)?;
        // Reuse only the original Insta storage envelope. The complete actual
        // value above uses the owning test's unchanged project-root relocation
        // and is retained separately without any further text rewrite.
        let (header, _) = original_text
            .split_once("\n---\n")
            .ok_or("missing Insta envelope")?;
        let first_file = format!("{header}\n---\n{first_bytes}\n");
        let repeat_file = format!("{header}\n---\n{repeat_bytes}\n");
        assert_eq!(first_file, repeat_file);
        let name = format!("{}.snap", case.id);
        fs::write(output.join("original").join(&name), &original)?;
        fs::write(output.join("first").join(&name), first_file.as_bytes())?;
        fs::write(output.join("repeat").join(&name), repeat_file.as_bytes())?;
        fs::write(
            output.join("raw-first").join(format!("{}.txt", case.id)),
            first_bytes.as_bytes(),
        )?;
        fs::write(
            output.join("raw-repeat").join(format!("{}.txt", case.id)),
            repeat_bytes.as_bytes(),
        )?;
        index.push(serde_json::json!({
            "id":case.id.as_str(), "history":case.history.as_str(),
            "expectedErrors":case.errors, "observedErrors":first.errors(),
            "originalSha256":sha(&original), "firstSha256":sha(first_file.as_bytes()),
            "repeatSha256":sha(repeat_file.as_bytes()), "rawSha256":sha(first_bytes.as_bytes()),
            "different":original != first_file.as_bytes()
        }));
        fs::write(
            output.join("index.partial.json"),
            serde_json::to_vec_pretty(&index)?,
        )?;
    }
    fs::write(
        output.join("index.complete.json"),
        serde_json::to_vec_pretty(&index)?,
    )?;
    println!("captured {} complete repeated history packets", index.len());
    Ok(())
}
