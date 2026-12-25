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
