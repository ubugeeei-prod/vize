//! `no-unsafe-enum-assignment` relates two types only when an enum could be
//! lost between them. Requests are counted, so a value or a receiver that can
//! hold no enum must not cost a round trip.
#![expect(
    clippy::disallowed_types,
    reason = "The checker SDK owns its profiling callback across request threads"
)]

use super::{retained_document_corsa_path, shared_answers::Requests};
use crate::linter::corsa_session::{
    CorsaTypeAwareSession, EnumCallArgument, EnumCallAsk, EnumCheckAsk, EnumReceiver,
    RelationRequest,
};
use std::sync::Arc;

// A module: in a script, `name` would be the one that the DOM declares.
const SOURCE: &str = "export {};
enum Fruit { Apple }
declare let text: string | undefined;
declare let fruit: Fruit | undefined;
declare let ready: boolean;
declare let name: string;
declare let count: number;
declare function show(ready: boolean): void;
text = name;
fruit = count;
fruit = ready;
show(ready);
";

/// The span of `part` within the statement `statement`.
fn span(statement: &str, part: &str) -> (u32, u32) {
    let start = SOURCE.find(statement).unwrap() + statement.find(part).unwrap();
    (start as u32, (start + part.len()) as u32)
}

fn assignment(statement: &str, target: &str, value: &str) -> RelationRequest {
    RelationRequest {
        enum_checks: vec![EnumCheckAsk::Pair {
            sender: span(statement, value),
            receiver: EnumReceiver::TypeAt(span(statement, target)),
            safe_operands: Vec::new(),
        }],
        ..RelationRequest::default()
    }
}

#[test]
fn flows_without_an_enum_ask_no_relation() {
    let Some(corsa_path) = retained_document_corsa_path() else {
        return;
    };
    let root = tempfile::tempdir().unwrap();
    let root = root.path().canonicalize().unwrap();
    std::fs::write(root.join("package.json"), "{}").unwrap();
    let file = root.join("Flows.ts");
    let file = file.to_str().unwrap();
    let requests = Arc::new(Requests::default());
    let mut session =
        CorsaTypeAwareSession::new_with_configure(file, Some(&corsa_path), None, |config| {
            config.with_profiler(requests.clone())
        })
        .unwrap();
    session.open_virtual_projects(&[(SOURCE, file)]).unwrap();
    let ask = |request: &RelationRequest| {
        requests.restart(&session);
        let document = session.document_query(file).unwrap();
        let (_, reply) = document
            .expression_facts(SOURCE, &[], Some(request))
            .unwrap();
        (reply.unwrap(), requests.take())
    };
    let located = ["getSourceFile", "getTypeAtLocations"];

    // The receiver has parts, and none is an enum.
    let (reply, asked) = ask(&assignment("text = name;", "text", "name"));
    assert!(reply.enum_checks[0].is_none());
    assert_eq!(
        asked,
        ["getSourceFile", "getTypeAtLocations", "getTypesOfType"]
    );
    let (_, asked) = ask(&assignment("text = name;", "text", "name"));
    assert_eq!(asked, located);

    // A boolean loses no enum, whatever receives it.
    let (reply, asked) = ask(&assignment("fruit = ready;", "fruit", "ready"));
    assert!(reply.enum_checks[0].is_none());
    assert_eq!(asked, located);
    let ready = span("show(ready);", "ready");
    let (reply, asked) = ask(&RelationRequest {
        enum_calls: vec![EnumCallAsk {
            call: span("show(ready);", "show(ready)"),
            arguments: vec![EnumCallArgument {
                node: ready,
                expression: ready,
                spread: false,
                literal: false,
                safe_operands: Vec::new(),
            }],
            tagged_template: false,
        }],
        ..RelationRequest::default()
    });
    assert!(reply.enum_calls[0][0].is_none());
    assert_eq!(asked, located);

    let (reply, _) = ask(&assignment("fruit = count;", "fruit", "count"));
    let found = reply.enum_checks[0].as_ref().unwrap();
    assert_eq!(found.names, ["Fruit"]);
    session.close();
}
