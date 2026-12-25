use super::{DiagnosticService, DiagnosticSeverity, Url, state_with_lsp_diagnostics};

#[test]
fn collect_produces_no_error_for_valid_jsx() {
    let state = state_with_lsp_diagnostics(true, false);
    let uri = Url::parse("file:///Valid.jsx").unwrap();
    state.documents.open(
        uri.clone(),
        "const App = () => <div class=\"a\">hello</div>;".to_string(),
        1,
        "javascriptreact".to_string(),
    );

    let diagnostics = DiagnosticService::collect(&state, &uri);

    assert!(
        !diagnostics
            .iter()
            .any(|d| d.severity == Some(DiagnosticSeverity::ERROR)),
        "valid JSX must not produce error diagnostics, got: {diagnostics:?}"
    );
}

#[test]
fn collect_accepts_default_parameter_in_native_jsx_map() {
    let state = state_with_lsp_diagnostics(true, false);
    let uri = Url::parse("file:///DefaultMap.jsx").unwrap();
    state.documents.open(
        uri.clone(),
        "const App = () => <ul>{items.map((item = fallback()) => <li>{item}</li>)}</ul>;"
            .to_string(),
        1,
        "javascriptreact".to_string(),
    );

    let diagnostics = DiagnosticService::collect(&state, &uri);
    assert!(
        !diagnostics
            .iter()
            .any(|d| d.severity == Some(DiagnosticSeverity::ERROR)),
        "native JSX preserves the default; unexpected diagnostics: {diagnostics:?}"
    );
}
