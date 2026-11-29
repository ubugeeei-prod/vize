use super::isolate_incomplete_expression;

#[test]
fn trailing_member_dot_keeps_a_completion_position() {
    for (source, emitted, mapped) in [
        ("foo.", "(foo. x as any)", "foo."),
        ("foo.bar.", "(foo.bar. x as any)", "foo.bar."),
        ("foo?.", "(foo?. x as any)", "foo?."),
        ("getApi().", "(getApi(). x as any)", "getApi()."),
        ("(foo.)", "((foo. x) as any)", "foo."),
        ("((foo.))", "(((foo. x)) as any)", "foo."),
    ] {
        let isolated = isolate_incomplete_expression(source);
        assert_eq!(isolated.as_str(), emitted, "{source}");
        assert_eq!(isolated.mapped_str(), mapped, "{source}");
    }
}

#[test]
fn valid_numeric_literal_and_non_null_assertion_stay() {
    assert_eq!(isolate_incomplete_expression("1.").as_str(), "1.");
    assert_eq!(isolate_incomplete_expression("foo!").as_str(), "foo!");
    assert_eq!(isolate_incomplete_expression("foo.bar").as_str(), "foo.bar");
    assert_eq!(isolate_incomplete_expression("(1.)").as_str(), "(1.)");
    assert_eq!(isolate_incomplete_expression("foo()").as_str(), "foo()");
}

#[test]
fn unclosed_call_drops_the_incomplete_argument() {
    assert_eq!(
        isolate_incomplete_expression("foo(bar").as_str(),
        "(foo as any)"
    );
    assert_eq!(
        isolate_incomplete_expression("foo(").as_str(),
        "(foo as any)"
    );
    assert_eq!(
        isolate_incomplete_expression("foo..").as_str(),
        "(foo as any)"
    );
}

#[test]
fn dangling_operators_remain_with_the_diagnostic_owner() {
    for source in ["count +", "ready &&", "value as"] {
        let isolated = super::isolate_diagnostic_expression(source);
        assert_eq!(isolated.as_str(), source, "{source}");
        assert!(!isolated.is_owned(), "{source}");
        assert!(isolated.has_unrepaired_syntax_error(), "{source}");
    }
    for (source, emitted) in [("foo.", "(foo. x as any)"), ("foo(", "(foo as any)")] {
        let isolated = super::isolate_diagnostic_expression(source);
        assert_eq!(isolated.as_str(), emitted, "{source}");
        assert!(!isolated.has_unrepaired_syntax_error(), "{source}");
    }
    assert!(!super::isolate_diagnostic_expression("count + 1").has_unrepaired_syntax_error());
}

#[test]
fn only_rejected_tails_end_unfinished() {
    for (source, unfinished) in [
        ("count +", true),
        (" ready && ", true),
        ("foo.", true),
        ("value as", true),
        ("count++", false),
        ("count--", false),
        ("count + ++", true),
        ("count + --", true),
        ("load(", true),
        ("load(value)", false),
        ("(ready", true),
        ("run(count", true),
        ("run(1); run(2)", false),
        ("/\\(/.test(text)", false),
        ("() => { count + }", false),
        ("() => count +", true),
        ("count++; /* increment */", false),
        ("count + /* c */", true),
        ("count + 1", false),
        ("a b", false),
        ("", false),
    ] {
        assert_eq!(super::ends_unfinished(source), unfinished, "{source}");
    }
}
