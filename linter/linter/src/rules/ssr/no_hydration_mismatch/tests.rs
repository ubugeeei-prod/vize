use super::NoHydrationMismatch;

#[test]
fn test_detects_math_random() {
    assert!(NoHydrationMismatch::check_expression("items.map(() => Math.random())").is_some());
}

#[test]
fn test_detects_date_now() {
    assert!(NoHydrationMismatch::check_expression("Date.now()").is_some());
}

#[test]
fn test_detects_new_date() {
    assert!(NoHydrationMismatch::check_expression("new Date()").is_some());
}

#[test]
fn test_detects_crypto_random() {
    assert!(NoHydrationMismatch::check_expression("crypto.randomUUID()").is_some());
}

#[test]
fn test_allows_safe_code() {
    let content = "items.map(item => item.name)";
    assert!(NoHydrationMismatch::check_expression(content).is_none());
}

#[test]
fn test_multibyte_content_does_not_panic() {
    // Regression: byte-wise scanning used to slice mid-character and panic
    // on non-ASCII expressions (e.g. Japanese comments in misskey).
    let content = "[\n\t// 行が選択されているときは範囲選択色の適用を行側に任せる\n\tcell.row,\n]";
    assert!(NoHydrationMismatch::check_expression(content).is_none());
}

#[test]
fn test_detects_pattern_after_multibyte_text() {
    let content = "// 乱数を使う\nMath.random()";
    assert!(NoHydrationMismatch::check_expression(content).is_some());
}

#[test]
fn test_ignores_string_literal_false_positive() {
    let content = r#"'Date.now and Math.random are just text'"#;
    assert!(NoHydrationMismatch::check_expression(content).is_none());
}

#[test]
fn test_ignores_double_quoted_raw_interpolation_text() {
    let content = r#""see the Date.now() docs for details""#;
    assert!(NoHydrationMismatch::check_expression(content).is_none());
}

#[test]
fn test_ignores_template_literal_raw_text_false_positive() {
    let content = r#"`Date.now and import.meta.env are just text`"#;
    assert!(NoHydrationMismatch::check_expression(content).is_none());
}

#[test]
fn test_detects_template_literal_embedded_expression() {
    let content = r#"`item-${Date.now()}`"#;
    assert_eq!(
        NoHydrationMismatch::check_expression(content).map(|(pattern, _)| pattern),
        Some("Date.now")
    );
}

#[test]
fn test_ignores_unrelated_member_chain() {
    let content = "globals.Date.now";
    assert!(NoHydrationMismatch::check_expression(content).is_none());
}

#[test]
fn test_ignores_process_env_substring_in_member_chain() {
    let content = "config.process.envName";
    assert!(NoHydrationMismatch::check_expression(content).is_none());
}

#[test]
fn test_ignores_method_call_substring_in_longer_member_name() {
    let content = "clock.getTime()zone";
    assert!(NoHydrationMismatch::check_expression(content).is_none());
}

#[test]
fn test_detects_member_method_call() {
    let content = "createdAt.getTime()";
    assert_eq!(
        NoHydrationMismatch::check_expression(content).map(|(pattern, _)| pattern),
        Some(".getTime()")
    );
}

#[test]
fn test_detects_import_meta_env() {
    let content = "import.meta.env.MODE";
    assert_eq!(
        NoHydrationMismatch::check_expression(content).map(|(pattern, _)| pattern),
        Some("import.meta.env")
    );
}
