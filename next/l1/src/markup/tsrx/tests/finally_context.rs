//! The unsupported finalizer diagnostic is preserved outside direct markup children.

use super::first_error;

#[test]
fn finally_after_handled_try_reports_exact_span_outside_direct_children() {
    let cases = [
        (
            "const v = @try { <i /> } @catch { <b /> } @finally { <u /> };",
            "TSRX2018 42..50",
        ),
        (
            "export function View() @{ @try { <i /> } @catch { <b /> } @finally { <u /> } }",
            "TSRX2018 58..66",
        ),
        (
            "const v = <div>{@try { <i /> } @catch { <b /> } @finally { <u /> }}</div>;",
            "TSRX2018 48..56",
        ),
    ];
    for (source, expected) in cases {
        assert_eq!(first_error(source), expected, "{source}");
    }
}
