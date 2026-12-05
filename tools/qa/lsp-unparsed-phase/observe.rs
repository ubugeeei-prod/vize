// Diagnostic-ref-only observer. The original test prefix and assertions stay byte-identical.
#[test]
fn qa_observe_unparsed_native_phase() {
    let _ = tracing_subscriber::fmt()
        .with_env_filter(
            "vize_editor_preparation=info,vize_maestro::ide::diagnostics=debug,corsa=trace",
        )
        .with_ansi(false)
        .with_test_writer()
        .try_init();
    let corsa_path = resolve_test_tsgo_binary().expect("required observed native host");
    for (label, source) in [
        ("unparsed", PARENT.to_owned()),
        (
            "parsed",
            PARENT.replace(TYPED, "const wrong: number = doubled;"),
        ),
    ] {
        let project = crate::test_support::tempdir().expect("observed project");
        write_vue_import_fixture(project.path());
        write_corsa_config(project.path(), &corsa_path);
        std::fs::write(project.path().join("src/Child.vue"), CHILD).expect("child");
        let path = project.path().join("src/Parent.vue");
        std::fs::write(&path, &source).expect("parent");
        let uri = Url::from_file_path(&path).expect("source uri");
        let state = state_for_fixture(project.path(), &uri, &source);
        state.load_workspace_config(project.path());
        let sync = DiagnosticService::collect(&state, &uri);
        let native_syntax = super::native::native_script_syntax(&state, &uri, &sync);
        let syntax = super::native::ScriptSyntax::of(&state, &uri, native_syntax);
        let fetched =
            crate::runtime::block_on(DiagnosticService::collect_corsa_diagnostics(&state, &uri));
        match fetched {
            super::corsa::collect::CorsaDiagnostics::Complete(rows) => {
                let raw = rows
                    .iter()
                    .map(|row| {
                        serde_json::json!({
                            "phase": row.phase, "diagnostic": row.diagnostic,
                        })
                    })
                    .collect::<Vec<_>>();
                let answered =
                    super::native::NativeFamily::answered(rows, Vec::new(), syntax, Vec::new());
                eprintln!(
                    "QA_NATIVE_PHASE {}",
                    serde_json::json!({
                        "label":label, "source":source, "nativeSyntax":native_syntax,
                        "syntax":format!("{syntax:?}"), "raw":raw,
                        "answered":answered.diagnostics.iter().map(|row| serde_json::json!({
                            "phase":row.phase,"diagnostic":row.diagnostic,
                        })).collect::<Vec<_>>(),
                        "ownsScriptSyntax":answered.owns_script_syntax,
                    })
                );
            }
            super::corsa::collect::CorsaDiagnostics::Unavailable(rows) => {
                panic!("observed native host unavailable: {rows:?}");
            }
        }
    }
}
