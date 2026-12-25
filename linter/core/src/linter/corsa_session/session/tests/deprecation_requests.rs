//! `no-deprecated` reads the tags of every name a document uses. Requests are
//! counted, so a name the document's own text settles must not cost one.
#![expect(
    clippy::disallowed_types,
    reason = "The checker SDK owns its profiling callback across request threads"
)]

use super::{retained_document_corsa_path, shared_answers::Requests};
use crate::linter::corsa_session::{
    CorsaTypeAwareSession, DeprecationAsk, DeprecationKind, RelationRequest,
};
use std::sync::Arc;

const PLAIN: &str = "const kept = 1;\nfunction run() {}\nvoid kept;\nvoid run;\n";
const TAGGED: &str = "/** @deprecated use kept */\nconst gone = 1;\nvoid gone;\n";
const ESCAPED: &str = "/** @\\u0064eprecated use kept */\nconst first = 1;\nvoid first;\n";
const ESCAPED_INSIDE: &str = "/** @depr\\u0065cated use kept */\nconst second = 1;\nvoid second;\n";

fn use_of(source: &str, name: &str) -> DeprecationAsk {
    let start = source.rfind(name).unwrap();
    DeprecationAsk {
        node: (start as u32, (start + name.len()) as u32),
        kind: DeprecationKind::Symbol,
    }
}

#[test]
fn names_of_a_document_without_tags_ask_for_none() {
    let Some(corsa_path) = retained_document_corsa_path() else {
        return;
    };
    let root = tempfile::tempdir().unwrap();
    let root = root.path().canonicalize().unwrap();
    std::fs::write(root.join("package.json"), "{}").unwrap();
    let plain = root.join("Plain.ts");
    let plain = plain.to_str().unwrap();
    let tagged = root.join("Tagged.ts");
    let tagged = tagged.to_str().unwrap();
    let escaped = root.join("Escaped.ts");
    let escaped = escaped.to_str().unwrap();
    let escaped_inside = root.join("EscapedInside.ts");
    let escaped_inside = escaped_inside.to_str().unwrap();
    let requests = Arc::new(Requests::default());
    let mut session =
        CorsaTypeAwareSession::new_with_configure(plain, Some(&corsa_path), None, |config| {
            config.with_profiler(requests.clone())
        })
        .unwrap();
    session
        .open_virtual_projects(&[
            (PLAIN, plain),
            (TAGGED, tagged),
            (ESCAPED, escaped),
            (ESCAPED_INSIDE, escaped_inside),
        ])
        .unwrap();
    let ask = |source: &str, file: &str, names: &[&str]| {
        requests.restart(&session);
        let request = RelationRequest {
            deprecations: names.iter().map(|name| use_of(source, name)).collect(),
            ..RelationRequest::default()
        };
        let document = session.document_query(file).unwrap();
        let (_, reply) = document
            .expression_facts(source, &[], Some(&request))
            .unwrap();
        let reasons = reply
            .unwrap()
            .deprecations
            .into_iter()
            .map(|found| found.map(|found| found.reason.to_string()))
            .collect::<Vec<_>>();
        let tag_requests = requests
            .take()
            .iter()
            .filter(|method| *method == "getJsDocTags")
            .count();
        (reasons, tag_requests)
    };
    assert_eq!(ask(PLAIN, plain, &["kept", "run"]), (vec![None, None], 0));
    assert_eq!(
        ask(TAGGED, tagged, &["gone"]),
        (vec![Some("use kept".to_string())], 1)
    );
    // An escaped tag name is left to the checker.
    assert_eq!(ask(ESCAPED, escaped, &["first"]).1, 1);
    assert_eq!(ask(ESCAPED_INSIDE, escaped_inside, &["second"]).1, 1);
    session.close();
}
