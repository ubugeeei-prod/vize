//! Additive correctness capture; never selected by the build command.
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    ffi::OsStr,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};
use vize::upstream_style::{
    EvaluationOptions, MapAssociation, ProviderIdentity, ProviderOutcome, evaluate,
};
use vize_ir_l1::{
    container::vue::{DescriptorOptions, Vue},
    markup::SurfaceParseOptions,
};
use vize_ir_l1_to_l2::style::preprocess_inputs::OriginalPreprocessorInput;
use vize_shared_lib::{
    Allocator, String, ToCompactString,
    config::{VueDialect, VueVersion},
    cstr,
};

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Case {
    id: String,
    language: String,
    raw_language: String,
    file_name: String,
    body: String,
    source: String,
    expected: String,
    dependencies: BTreeMap<String, String>,
}

fn provider(value: &ProviderIdentity) -> Value {
    json!({"package":value.package(), "resolvedEntry":value.resolved_entry(), "reportedVersion":value.reported_version()})
}

fn capture(case: &Case, project: &Path, node: &OsStr) -> Result<Value, String> {
    if case.id.is_empty()
        || !case
            .id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err("case id is not a controlled directory name".into());
    }
    let leaf = Path::new(case.file_name.as_str());
    if leaf.is_absolute()
        || leaf.components().count() != 1
        || case.file_name == "."
        || case.file_name == ".."
    {
        return Err("case filename is not a controlled leaf".into());
    }
    let directory = project.join(case.id.as_str());
    let file = directory.join(leaf);
    let source = std::fs::read_to_string(&file).map_err(|error| error.to_compact_string())?;
    if source.as_str() != case.source.as_str() {
        return Err("actual SFC bytes differ from the frozen request".into());
    }
    for (name, expected) in &case.dependencies {
        if name.is_empty()
            || !name
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte == b'.')
            || name == "."
            || name == ".."
        {
            return Err("dependency filename is not a controlled leaf".into());
        }
        let actual = std::fs::read_to_string(directory.join(name.as_str()))
            .map_err(|error| error.to_compact_string())?;
        if actual.as_str() != expected.as_str() {
            return Err("actual dependency bytes differ from the frozen request".into());
        }
    }
    let arena = Allocator::default();
    let owner = Vue.observe_descriptor(
        &arena,
        &source,
        DescriptorOptions {
            version: VueVersion::V3,
            dialect: VueDialect::Vue,
            template: SurfaceParseOptions::default(),
        },
    );
    let admitted = owner
        .admitted()
        .map_err(|error| cstr!("original descriptor refused: {error:?}"))?;
    let mut styles = admitted.styles();
    let style = styles
        .next()
        .ok_or_else(|| String::from("original style is absent"))?;
    if styles.next().is_some() {
        return Err("case has an unexpected additional style".into());
    }
    let input = OriginalPreprocessorInput::from_style(style)
        .map_err(|error| cstr!("original input refused: {error:?}"))?
        .ok_or_else(|| String::from("case did not select an upstream input"))?;
    if input.source() != case.body.as_str() || input.upstream_language() != case.language.as_str() {
        return Err("original input body/language differ from the frozen request".into());
    }
    let raw_language = input
        .attrs()
        .iter()
        .find(|attr| attr.name == "lang")
        .and_then(|attr| attr.value);
    if raw_language != Some(case.raw_language.as_str()) {
        return Err("original alias was not retained".into());
    }
    let options = EvaluationOptions {
        work_timeout: Duration::from_secs(10),
        max_evidence_bytes_per_stream: 1024 * 1024,
    };
    let evaluated = evaluate(node, &file, &input, &options);
    let evaluation = evaluated
        .for_input(&input)
        .map_err(|error| cstr!("actual result lost original custody: {error:?}"))?;
    let evidence = evaluation.process();
    let process = json!({
        "status":evidence.status().map(|status| json!({"code":status.code(),"success":status.success(),"display":status.to_compact_string()})),
        "stdout":evidence.stdout(),"stderr":evidence.stderr(),"response":evidence.response(),
        "stdoutBytes":evidence.stdout_bytes(),"stderrBytes":evidence.stderr_bytes(),"responseBytes":evidence.response_bytes(),
        "timedOut":evidence.timed_out(),"groupDrained":evidence.group_drained(),
        "forcedCleanup":evidence.forced_cleanup(),"rawComplete":evidence.raw_complete(),
    });
    let outcome = match evaluation.outcome() {
        Err(error) => {
            json!({"kind":"transport-failure","issue":cstr!("{:?}",error.issue()),"message":error.message()})
        }
        Ok(ProviderOutcome::Unavailable { packages }) => {
            json!({"kind":"unavailable","packages":packages})
        }
        Ok(ProviderOutcome::Failed {
            provider: identity,
            error,
        }) => json!({
            "kind":"error","provider":provider(identity),"error":{
                "text":error.text(),"message":error.message(),"name":error.name(),"stack":error.stack(),"fields":error.fields(),
            },
        }),
        Ok(ProviderOutcome::Compiled {
            provider: identity,
            output,
        }) => {
            let map = output.source_map();
            let association = match map.association() {
                MapAssociation::Absent => json!({"kind":"absent"}),
                MapAssociation::Refused { issue } => {
                    json!({"kind":"refused","issue":cstr!("{issue:?}")})
                }
                MapAssociation::Body { sources } => {
                    json!({"kind":"body","sources":sources.iter().map(|source| json!({"raw":source.raw(),"resolved":source.resolved(),"entrypoint":source.is_entrypoint()})).collect::<Vec<_>>()})
                }
            };
            json!({"kind":"compiled","provider":provider(identity),"css":output.css(),"rawMap":map.raw(),"association":association,"reportedDependencies":output.reported_dependencies()})
        }
    };
    let span = input.block().span();
    let slice = source
        .get(span.start as usize..span.end as usize)
        .ok_or_else(|| String::from("original span is not a source slice"))?;
    Ok(json!({
        "id":case.id,"expected":case.expected,"file":file,"source":source,
        "input":{"body":input.source(),"language":input.upstream_language(),"rawLanguage":raw_language,
            "containerIndex":input.container_index(),"styleIndex":input.style_index(),"firstLine":input.first_line(),"block":[span.start,span.end],
            "attrs":input.attrs().iter().map(|attr|json!({"name":attr.name,"value":attr.value,"span":[attr.span.start,attr.span.end]})).collect::<Vec<_>>(),
            "rootIdentity":core::ptr::eq(input.block().root_source(),source.as_str()),"sliceIdentity":core::ptr::eq(input.source(),slice),
            "versionMatches":input.source_version().check(&input).is_ok()},
        "process":process,"outcome":outcome,
    }))
}

fn write_capture(
    path: &Path,
    rows: &[Value],
    expected: usize,
    complete: bool,
    error: Option<&str>,
) -> Result<(), String> {
    let packet = json!({"schema":"vize-upstream-produced-capture-v1","expectedRows":expected,"complete":complete,"rows":rows,"error":error});
    let bytes = serde_json::to_vec(&packet).map_err(|error| error.to_compact_string())?;
    let mut pending = checkpoint_file(path)?;
    // A killed writer may leave a partial temporary file, but never truncates
    // the last complete checkpoint published at the requested capture path.
    pending
        .write_all(&bytes)
        .map_err(|error| error.to_compact_string())?;
    pending
        .persist(path)
        .map_err(|error| error.to_compact_string())?;
    Ok(())
}

fn checkpoint_file(path: &Path) -> Result<tempfile::NamedTempFile, String> {
    let parent = path
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    tempfile::NamedTempFile::new_in(parent).map_err(|error| error.to_compact_string())
}

fn run() -> Result<(), String> {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let [inputs, project, capture_file, node] = args.as_slice() else {
        return Err(
            "expected frozen inputs, controlled project, capture path and actual Node executable"
                .into(),
        );
    };
    let bytes = std::fs::read(inputs).map_err(|error| error.to_compact_string())?;
    let cases: Vec<Case> =
        serde_json::from_slice(&bytes).map_err(|error| error.to_compact_string())?;
    if cases.len() != 36 {
        return Err("frozen capture requires exactly 36 cases".into());
    }
    let project = PathBuf::from(project);
    let capture_file = PathBuf::from(capture_file);
    let mut rows = Vec::new();
    write_capture(&capture_file, &rows, cases.len(), false, None)?;
    for case in &cases {
        match capture(case, &project, node) {
            Ok(row) => rows.push(row),
            Err(error) => {
                write_capture(&capture_file, &rows, cases.len(), false, Some(&error))?;
                return Err(error);
            }
        }
        write_capture(&capture_file, &rows, cases.len(), false, None)?;
    }
    let unexpected = rows.iter().any(|row| {
        row.get("expected").and_then(Value::as_str)
            != row
                .get("outcome")
                .and_then(|value| value.get("kind"))
                .and_then(Value::as_str)
    });
    let failure = unexpected.then_some(
        "one or more actual attempts did not return their declared upstream outcome kind",
    );
    write_capture(&capture_file, &rows, cases.len(), true, failure)?;
    if let Some(error) = failure {
        return Err(error.into());
    }
    println!("captured {} original upstream attempts", rows.len());
    Ok(())
}

fn main() {
    if let Err(error) = run() {
        eprintln!("{error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod checkpoint_tests {
    use super::{checkpoint_file, write_capture};
    use std::io::Write;

    #[test]
    fn last_complete_checkpoint_survives_an_abandoned_partial_replacement() {
        let root = tempfile::tempdir().unwrap();
        let path = root.path().join("capture.json");
        write_capture(&path, &[], 36, false, None).unwrap();
        let previous = std::fs::read(&path).unwrap();
        let mut abandoned = checkpoint_file(&path).unwrap();
        abandoned.write_all(b"{partial checkpoint").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), previous);
        drop(abandoned);
        assert_eq!(std::fs::read(&path).unwrap(), previous);
        write_capture(&path, &[], 36, true, Some("retained failure")).unwrap();
        let next: serde_json::Value =
            serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
        assert_eq!(next["complete"], true);
        assert_eq!(next["error"], "retained failure");
        assert_eq!(std::fs::read_dir(root.path()).unwrap().count(), 1);
    }
}
