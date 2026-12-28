//! Request counts, not timings: a second document that meets the same types
//! must not ask the checker about them again.
#![expect(
    clippy::disallowed_types,
    reason = "The checker SDK owns its profiling callback across request threads"
)]

use super::retained_document_corsa_path;
use crate::linter::corsa_session::{
    CorsaTypeAwareSession, ExpressionFact, ExpressionQuery, Facets, detail,
};
use corsa::{
    api::{ApiProfileEvent, ApiProfilePhase, ApiProfiler},
    runtime::block_on,
};
use serde_json::{Value, json};
use std::sync::{Arc, Mutex};

#[derive(Default)]
pub(super) struct Requests(Mutex<Vec<String>>);

impl ApiProfiler for Requests {
    fn on_profile(&self, event: &ApiProfileEvent) {
        if event.phase == ApiProfilePhase::Transport {
            self.0.lock().unwrap().push(event.method.as_str().into());
        }
    }
}

impl Requests {
    /// Forgets the requests so far. The checker releases a replaced snapshot in
    /// the background, so that request must arrive before any are counted.
    pub(super) fn restart(&self, session: &CorsaTypeAwareSession) {
        block_on(session.session.client().drain_snapshot_releases()).unwrap();
        self.take();
    }

    pub(super) fn take(&self) -> Vec<String> {
        let mut methods = std::mem::take(&mut *self.0.lock().unwrap());
        methods.sort();
        methods
    }
}

fn queries(source: &str) -> Vec<ExpressionQuery> {
    ["element;", "maybe;", "load;"]
        .into_iter()
        .map(|statement| {
            let start = source.rfind(statement).unwrap() as u32;
            let mut query = ExpressionQuery::at(start, start + statement.len() as u32 - 1);
            query.detail = true;
            query.signatures = true;
            query.promise = Facets(0xff);
            query.function_returns = Some(false);
            query.tree = detail::OBJECT_KIND | detail::CALLABLE;
            query
        })
        .collect()
}

/// The high `objectFlags` bits record what the checker has computed so far, so
/// they grow while it answers. No rule reads them.
fn without_progress_bits(mut value: Value) -> Value {
    match &mut value {
        Value::Object(fields) => {
            fields.remove("objectFlags");
            for field in fields.values_mut() {
                *field = without_progress_bits(field.take());
            }
        }
        Value::Array(items) => {
            for item in items {
                *item = without_progress_bits(item.take());
            }
        }
        _ => {}
    }
    value
}

fn summary(facts: &[ExpressionFact]) -> Vec<Value> {
    facts
        .iter()
        .map(|fact| {
            without_progress_bits(json!({
                "texts": fact.type_texts.iter().map(|text| text.as_str()).collect::<Vec<_>>(),
                "properties": fact.property_names.len(),
                "detail": fact.detail, "returns": fact.returns, "tree": fact.tree,
            }))
        })
        .collect()
}

#[test]
fn documents_of_one_snapshot_ask_about_a_shared_type_once() {
    let Some(corsa_path) = retained_document_corsa_path() else {
        return;
    };
    let root = tempfile::tempdir().unwrap();
    let root = root.path().canonicalize().unwrap();
    std::fs::write(root.join("package.json"), "{}").unwrap();
    std::fs::write(
        root.join("shared.ts"),
        "export declare const maybe: Promise<string> | undefined;\n\
         export declare function load(id: number): Promise<HTMLElement>;\n",
    )
    .unwrap();
    let source = "import { load, maybe } from './shared';\n\
        declare const element: HTMLElement;\nelement;\nmaybe;\nload;\n";
    let names = ["First.ts", "Second.ts"].map(|name| root.join(name));
    let [first, second] = [0, 1].map(|index| names[index].to_str().unwrap());
    let requests = Arc::new(Requests::default());
    let mut session =
        CorsaTypeAwareSession::new_with_configure(first, Some(&corsa_path), None, |config| {
            config.with_profiler(requests.clone())
        })
        .unwrap();
    session
        .open_virtual_projects(&[(source, first), (source, second)])
        .unwrap();
    let ask = |session: &CorsaTypeAwareSession, name: &str| {
        requests.restart(session);
        let document = session.document_query(name).unwrap();
        let (facts, _) = document
            .expression_facts(source, &queries(source), None)
            .unwrap();
        (summary(&facts), requests.take())
    };

    let (expected, cold) = ask(&session, first);
    let (shared, warm) = ask(&session, second);
    assert!(cold.len() > 20, "{cold:?}");
    assert_eq!(shared, expected);
    assert_eq!(warm, ["getSourceFile", "getTypeAtLocations"]);

    // A new snapshot renumbers types, so nothing may outlive the old one.
    let edited = source.replace("HTMLElement", "HTMLInputElement");
    session.open_virtual_projects(&[(&edited, second)]).unwrap();
    let (again, refreshed) = ask(&session, first);
    assert_eq!(again.len(), expected.len());
    assert_eq!(refreshed, cold);
    session.close();
}

#[test]
fn default_type_rendering_is_shared_without_replacing_response_texts() {
    use crate::linter::corsa_session::checker_memo::CheckerMemo;

    let Some(corsa_path) = retained_document_corsa_path() else {
        return;
    };
    let root = tempfile::tempdir().unwrap();
    let root = root.path().canonicalize().unwrap();
    std::fs::write(root.join("package.json"), "{}").unwrap();
    let source = include_str!(concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/../../tests/_fixtures/differential/linter/snapshot-default-type-rendering/entry.ts.txt"
    ));
    let names = ["First.ts", "Second.ts"].map(|name| root.join(name));
    let [first, second] = [0, 1].map(|index| names[index].to_str().unwrap());
    let requests = Arc::new(Requests::default());
    let mut session =
        CorsaTypeAwareSession::new_with_configure(first, Some(&corsa_path), None, |config| {
            config.with_profiler(requests.clone())
        })
        .unwrap();
    session
        .open_virtual_projects(&[(source, first), (source, second)])
        .unwrap();

    let read = |name: &str| {
        let document = session.document_query(name).unwrap();
        block_on(session.session.get_type_at_position(
            document.virtual_file_wire.as_str(),
            source.rfind("literal").unwrap() as u32,
        ))
        .unwrap()
        .unwrap()
    };
    let mut first_type = read(first);
    let second_type = read(second);
    assert_eq!(first_type.id, second_type.id);
    let raw = block_on(
        session
            .session
            .type_to_string(first_type.id.clone(), None, None),
    )
    .unwrap();
    assert_eq!(raw, "true");
    requests.restart(&session);
    let first_memo = CheckerMemo::new(&session.session, &session.answers);
    let second_memo = CheckerMemo::new(&session.session, &session.answers);
    first_type.texts.clear();
    assert_eq!(
        block_on(first_memo.render_type_texts(&first_type)).unwrap(),
        [raw.as_str()],
    );
    assert_eq!(
        block_on(second_memo.default_type_text(&second_type.id)).unwrap(),
        raw.as_str(),
    );
    assert_eq!(requests.take(), ["typeToString"]);

    // Texts already supplied by the checker take precedence over its raw printer.
    let answers = crate::linter::corsa_session::snapshot_answers::SnapshotAnswers::default();
    let memo = CheckerMemo::new(&session.session, &answers);
    first_type.texts = vec![" alternate ".into(), "alternate".into(), " ".into()];
    assert_eq!(
        block_on(memo.default_type_text(&first_type.id)).unwrap(),
        "true"
    );
    assert_eq!(
        block_on(memo.render_type_texts(&first_type)).unwrap(),
        ["alternate"],
    );
    assert_eq!(requests.take(), ["typeToString"]);

    let edited = source.replace("literal: true", "literal: false");
    session.open_virtual_projects(&[(&edited, second)]).unwrap();
    let document = session.document_query(second).unwrap();
    let updated = block_on(session.session.get_type_at_position(
        document.virtual_file_wire.as_str(),
        edited.rfind("literal").unwrap() as u32,
    ))
    .unwrap()
    .unwrap();
    requests.restart(&session);
    let memo = CheckerMemo::new(&session.session, &session.answers);
    assert_eq!(
        block_on(memo.default_type_text(&updated.id)).unwrap(),
        "false"
    );
    assert_eq!(requests.take(), ["typeToString"]);
    session.close();
}

#[test]
fn single_and_batch_queries_reuse_the_same_native_symbol_type() {
    use crate::linter::corsa_session::checker_memo::CheckerMemo;

    let Some(corsa_path) = retained_document_corsa_path() else {
        return;
    };
    let root = tempfile::tempdir().unwrap();
    let root = root.path().canonicalize().unwrap();
    std::fs::write(root.join("package.json"), "{}").unwrap();
    let source = "export declare const first: true;\nexport declare const second: false;\nvoid first;\nvoid second;\n";
    let filename = root.join("Entry.ts");
    let filename = filename.to_str().unwrap();
    let requests = Arc::new(Requests::default());
    let mut session =
        CorsaTypeAwareSession::new_with_configure(filename, Some(&corsa_path), None, |config| {
            config.with_profiler(requests.clone())
        })
        .unwrap();
    session
        .open_virtual_projects(&[(source, filename)])
        .unwrap();
    let read_symbols = |session: &CorsaTypeAwareSession, source: &str| {
        let document = session.document_query(filename).unwrap();
        ["first", "second"].map(|name| {
            block_on(session.session.get_symbol_at_position(
                document.virtual_file_wire.as_str(),
                source.rfind(name).unwrap() as u32,
            ))
            .unwrap()
            .unwrap()
            .id
        })
    };
    let [first, second] = read_symbols(&session, source);
    // Direct calls independently establish endpoint equivalence for both symbols.
    let expected_first = block_on(session.session.get_type_of_symbol(first.clone())).unwrap();
    let expected_second = block_on(session.session.get_type_of_symbol(second.clone())).unwrap();
    assert_eq!(
        block_on(
            session
                .session
                .get_types_of_symbols(vec![second.clone(), first.clone()])
        )
        .unwrap(),
        [expected_second.clone(), expected_first.clone()]
    );
    requests.restart(&session);
    let memo = CheckerMemo::new(&session.session, &session.answers);
    assert_eq!(
        block_on(memo.get_type_of_symbol(first.clone())).unwrap(),
        expected_first
    );
    assert_eq!(
        block_on(memo.get_types_of_symbols(vec![second.clone(), first.clone(), second.clone()]))
            .unwrap(),
        [
            expected_second.clone(),
            expected_first,
            expected_second.clone()
        ]
    );
    let second_reader = CheckerMemo::new(&session.session, &session.answers);
    assert_eq!(
        block_on(second_reader.get_type_of_symbol(second)).unwrap(),
        expected_second
    );
    assert_eq!(requests.take(), ["getTypeOfSymbol", "getTypesOfSymbols"]);

    let edited = source.replace("first: true", "first: 'edited'");
    session
        .open_virtual_projects(&[(&edited, filename)])
        .unwrap();
    let [updated, _] = read_symbols(&session, &edited);
    let oracle = block_on(session.session.get_type_of_symbol(updated.clone())).unwrap();
    requests.restart(&session);
    let memo = CheckerMemo::new(&session.session, &session.answers);
    let answer = block_on(memo.get_types_of_symbols(vec![updated.clone()])).unwrap();
    assert_eq!(answer, [oracle.clone()]);
    assert_eq!(block_on(memo.get_type_of_symbol(updated)).unwrap(), oracle);
    assert_eq!(requests.take(), ["getTypesOfSymbols"]);
    assert_eq!(
        block_on(memo.default_type_text(&oracle.unwrap().id)).unwrap(),
        "\"edited\""
    );
    session.close();
}
