use serde_json::{Value, json};
use std::{env, error::Error, fs, path::Path};
use vize_musea::{Allocator, ArtParseOptions, parse_art};

fn place(rows: &mut Vec<Value>, label: &str, value: &str, source: &str) {
    let base = source.as_ptr() as usize;
    let pointer = value.as_ptr() as usize;
    let end = base + source.len();
    let within = pointer >= base && pointer <= end && value.len() <= end - pointer;
    rows.push(json!({
        "label": label,
        "value": value,
        "bytes": value.len(),
        "storage": if within { "source" } else { "arena-or-static" },
        "source_offset": within.then(|| pointer - base),
    }));
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<_> = env::args().collect();
    assert_eq!(args.len(), 3, "input path and output directory");
    let source = fs::read_to_string(&args[1])?;
    let output = Path::new(&args[2]);
    fs::create_dir_all(output)?;
    let allocator = Allocator::new();
    let descriptor = parse_art(&allocator, &source, ArtParseOptions::default())?;
    assert_eq!(descriptor.filename, "");
    assert_eq!(descriptor.source, source);
    assert_eq!(descriptor.variants.len(), 3);
    assert_eq!(descriptor.styles.len(), 1);
    assert_eq!(descriptor.metadata.tags.len(), 3);
    assert!(descriptor.variants.iter().all(|v| v.args.is_empty()));
    let debug = format!("{descriptor:#?}\n");
    let mut placements = Vec::new();
    place(&mut placements, "filename", descriptor.filename, &source);
    place(&mut placements, "source", descriptor.source, &source);
    let metadata = &descriptor.metadata;
    place(&mut placements, "metadata.title", metadata.title, &source);
    for (label, value) in [
        ("metadata.description", metadata.description),
        ("metadata.component", metadata.component),
        ("metadata.category", metadata.category),
    ] {
        if let Some(value) = value {
            place(&mut placements, label, value, &source);
        }
    }
    for (index, value) in metadata.tags.iter().enumerate() {
        place(
            &mut placements,
            &format!("metadata.tags[{index}]"),
            value,
            &source,
        );
    }
    for (index, variant) in descriptor.variants.iter().enumerate() {
        place(
            &mut placements,
            &format!("variants[{index}].name"),
            variant.name,
            &source,
        );
        place(
            &mut placements,
            &format!("variants[{index}].template"),
            variant.template,
            &source,
        );
    }
    for (label, script) in [
        ("script_setup", &descriptor.script_setup),
        ("script", &descriptor.script),
    ] {
        if let Some(script) = script {
            place(
                &mut placements,
                &format!("{label}.content"),
                script.content,
                &source,
            );
            if let Some(lang) = script.lang {
                place(&mut placements, &format!("{label}.lang"), lang, &source);
            }
        }
    }
    for (index, style) in descriptor.styles.iter().enumerate() {
        place(
            &mut placements,
            &format!("styles[{index}].content"),
            style.content,
            &source,
        );
        if let Some(lang) = style.lang {
            place(
                &mut placements,
                &format!("styles[{index}].lang"),
                lang,
                &source,
            );
        }
    }
    let bytes = serde_json::to_vec(&descriptor.into_owned())?;
    fs::write(output.join("owned.json"), bytes)?;
    fs::write(output.join("debug.txt"), debug)?;
    fs::write(
        output.join("placements.json"),
        serde_json::to_vec(&placements)?,
    )?;
    fs::write(output.join("source.vue"), source)?;
    fs::write(
        output.join("status.json"),
        b"{\"parse_ok\":true,\"default_filename_empty\":true}\n",
    )?;
    Ok(())
}
