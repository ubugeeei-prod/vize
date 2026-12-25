//! Speculative transforms answer byte-for-byte what the ordinary path does.

use std::io::{self, BufReader, Cursor, Read};
use std::path::PathBuf;
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use vize_shared_lib::{String as CompactString, cstr, path::canonicalize_non_verbatim};

use super::speculation::{Claim, MAX_PROJECT_FILES, MAX_READY_BYTES, Ticket, Waiter};
use super::wire::readdress;
use super::{ReplyOrder, Speculation, TYPE_SOURCE_MAX_AGE, serve_speculating};
use crate::commands::content_mapper::read_frame;
use crate::commands::content_mapper::test_support::{PROJECT_HANDLE, initialize_request};

const PARENT: &str = "<script setup lang=\"ts\">\nimport Child from './Child.vue'\nconst count: number = 1\n</script>\n<template><Child :value=\"count\" /></template>\n";
const CHILD: &str = "<script setup lang=\"ts\">\ndefineProps<{ value: number }>()\n</script>\n<template><p>{{ value }}</p></template>\n";
/// Outside the tsconfig `include`, so never prefetched.
const STRAY: &str = "<template><div v-if=\"true\">{{ 1 + 1 }}</div></template>\n";

struct Fixture {
    _directories: Vec<tempfile::TempDir>,
    root: PathBuf,
    /// The directory as the host names it.
    host: PathBuf,
}

impl Fixture {
    fn new() -> Self {
        let directory = tempfile::tempdir().unwrap();
        let root = canonicalize_non_verbatim(directory.path());
        for (relative, content) in [
            ("tsconfig.json", r#"{"include":["src"]}"#),
            ("src/Parent.vue", PARENT),
            ("src/Child.vue", CHILD),
            ("stray/Stray.vue", STRAY),
        ] {
            let path = root.join(relative);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(path, content).unwrap();
        }
        Self {
            _directories: vec![directory],
            host: root.clone(),
            root,
        }
    }

    /// The same files, named by the host through a symlinked directory.
    #[cfg(unix)]
    fn aliased() -> Self {
        let mut fixture = Self::new();
        let alias = tempfile::tempdir().unwrap();
        fixture.host = canonicalize_non_verbatim(alias.path()).join("project");
        std::os::unix::fs::symlink(&fixture.root, &fixture.host).unwrap();
        fixture._directories.push(alias);
        fixture
    }

    fn file(&self, relative: &str) -> CompactString {
        CompactString::from(self.host.join(relative).to_str().unwrap())
    }

    /// `initialize` and a command-line check's `openProject`.
    fn open(&self, compiler_options: Value) -> Vec<Request> {
        vec![
            Request::now(initialize_request()),
            Request::now(json!({
                "jsonrpc": "2.0",
                "id": 2,
                "method": "openProject",
                "params": {
                    "configFileName": self.host.join("tsconfig.json"),
                    "projectHandle": PROJECT_HANDLE,
                    "compilerOptions": compiler_options,
                }
            })),
        ]
    }

    fn transform(&self, id: u64, relative: &str, content: &str) -> Value {
        json!({
            "jsonrpc": "2.0",
            "id": id,
            "method": "transform",
            "params": {
                "fileName": self.file(relative),
                "content": content,
                "projectHandle": PROJECT_HANDLE,
            }
        })
    }
}

/// A request, and what must hold before the server reads it.
struct Request {
    body: Value,
    gate: Gate,
}

enum Gate {
    Now,
    /// Wait until this file's prefetched reply is ready.
    Ready(CompactString),
    /// This file has no prefetched reply.
    Gone(CompactString),
}

impl Request {
    const fn now(body: Value) -> Self {
        Self {
            body,
            gate: Gate::Now,
        }
    }

    const fn after(body: Value, gate: Gate) -> Self {
        Self { body, gate }
    }
}

/// Hands the server one request at a time, each once its gate holds.
struct Paced<'a> {
    requests: std::vec::IntoIter<Request>,
    current: Cursor<Vec<u8>>,
    speculation: &'a Speculation,
}

impl Read for Paced<'_> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let read = self.current.read(buf)?;
        if read > 0 {
            return Ok(read);
        }
        let Some(request) = self.requests.next() else {
            return Ok(0);
        };
        match &request.gate {
            Gate::Now => {}
            Gate::Ready(file) => {
                let started = Instant::now();
                while !self.speculation.ready(PROJECT_HANDLE, file) {
                    if started.elapsed() > Duration::from_secs(60) {
                        return Err(io::Error::other(cstr!("{file} was never prefetched")));
                    }
                    std::thread::sleep(Duration::from_millis(1));
                }
            }
            Gate::Gone(file) if self.speculation.ready(PROJECT_HANDLE, file) => {
                return Err(io::Error::other(cstr!("{file} is still prefetched")));
            }
            Gate::Gone(_) => {}
        }
        let body = serde_json::to_vec(&request.body).map_err(io::Error::other)?;
        let mut frame = cstr!("Content-Length: {}\r\n\r\n", body.len())
            .as_bytes()
            .to_vec();
        frame.extend_from_slice(&body);
        self.current = Cursor::new(frame);
        self.current.read(buf)
    }
}

fn serve(requests: Vec<Request>, order: ReplyOrder, speculation: &Speculation) -> Vec<Vec<u8>> {
    let mut reader = BufReader::new(Paced {
        requests: requests.into_iter(),
        current: Cursor::new(Vec::new()),
        speculation,
    });
    let mut output = Vec::new();
    serve_speculating(&mut reader, &mut output, order, speculation).unwrap();
    let mut written = Cursor::new(output);
    let mut bodies = Vec::new();
    while let Some(body) = read_frame(&mut written).unwrap() {
        bodies.push(body);
    }
    bodies
}

/// Replies stay fresh for the whole test, however slowly a loaded machine
/// reaches a gate; freshness itself is tested with a zero window.
fn speculating() -> Speculation {
    Speculation::new(Duration::from_secs(600), MAX_READY_BYTES, MAX_PROJECT_FILES)
}

/// The ordinary path for the same requests, with every gate dropped.
fn ordinary(requests: &[Request], order: ReplyOrder) -> Vec<Vec<u8>> {
    let requests = requests
        .iter()
        .map(|request| Request::now(request.body.clone()))
        .collect();
    serve(
        requests,
        order,
        &Speculation::new(TYPE_SOURCE_MAX_AGE, 0, 0),
    )
}

fn check() -> Value {
    json!({ "build": true })
}

fn ids(bodies: &[Vec<u8>]) -> Vec<Value> {
    bodies
        .iter()
        .map(|body| serde_json::from_slice::<Value>(body).unwrap()["id"].clone())
        .collect()
}

#[test]
fn prefetched_transforms_answer_byte_identically() {
    let fixture = Fixture::new();
    let mut requests = fixture.open(check());
    for (id, name, content) in [(3, "src/Parent.vue", PARENT), (4, "src/Child.vue", CHILD)] {
        let body = fixture.transform(id, name, content);
        requests.push(Request::after(body, Gate::Ready(fixture.file(name))));
    }
    requests.push(Request::after(
        fixture.transform(5, "src/Parent.vue", PARENT),
        Gate::Gone(fixture.file("src/Parent.vue")),
    ));
    let expected = ordinary(&requests, ReplyOrder::Request);
    let speculation = speculating();
    assert_eq!(serve(requests, ReplyOrder::Request, &speculation), expected);
    // Each prefetched reply serves one request; the repeat transforms again.
    assert_eq!((speculation.served(), speculation.ready_bytes()), (2, 0));
}

/// TypeScript names root files under the config directory it was given, so
/// the prefetch keys them by that spelling, not the canonical one.
#[cfg(unix)]
#[test]
fn a_symlinked_project_is_prefetched_by_the_hosts_spelling() {
    let fixture = Fixture::aliased();
    let mut requests = fixture.open(check());
    requests.push(Request::after(
        fixture.transform(3, "src/Child.vue", CHILD),
        Gate::Ready(fixture.file("src/Child.vue")),
    ));
    let expected = ordinary(&requests, ReplyOrder::Request);
    let speculation = speculating();
    assert_eq!(serve(requests, ReplyOrder::Request, &speculation), expected);
    assert_eq!(speculation.served(), 1);
}

#[test]
fn an_edited_buffer_takes_the_ordinary_path() {
    let fixture = Fixture::new();
    let mut requests = fixture.open(check());
    let edited = PARENT.replace("= 1", "= 2");
    requests.push(Request::after(
        fixture.transform(3, "src/Parent.vue", &edited),
        Gate::Ready(fixture.file("src/Parent.vue")),
    ));
    requests.push(Request::now(fixture.transform(4, "stray/Stray.vue", STRAY)));
    requests.push(Request::after(
        fixture.transform(5, "src/Child.vue", CHILD),
        Gate::Gone(fixture.file("src/Parent.vue")),
    ));
    let expected = ordinary(&requests, ReplyOrder::Request);
    let speculation = speculating();
    assert_eq!(serve(requests, ReplyOrder::Request, &speculation), expected);
    assert!(speculation.served() <= 1);
}

#[test]
fn a_stale_prefetch_is_never_served() {
    let fixture = Fixture::new();
    // One prefetched input: a second stored reply would age this one out
    // before the request, and the gate would never open.
    std::fs::write(
        fixture.root.join("tsconfig.json"),
        r#"{"files":["src/Child.vue"]}"#,
    )
    .unwrap();
    let mut requests = fixture.open(check());
    requests.push(Request::after(
        fixture.transform(3, "src/Child.vue", CHILD),
        Gate::Ready(fixture.file("src/Child.vue")),
    ));
    let expected = ordinary(&requests, ReplyOrder::Request);
    let speculation = Speculation::new(Duration::ZERO, MAX_READY_BYTES, MAX_PROJECT_FILES);
    assert_eq!(serve(requests, ReplyOrder::Request, &speculation), expected);
    assert_eq!(speculation.served(), 0);
}

#[test]
fn close_project_drops_prefetched_replies() {
    let fixture = Fixture::new();
    let mut requests = fixture.open(check());
    requests.push(Request::after(
        json!({
            "jsonrpc": "2.0",
            "id": 3,
            "method": "closeProject",
            "params": { "projectHandle": PROJECT_HANDLE }
        }),
        Gate::Ready(fixture.file("src/Child.vue")),
    ));
    requests.push(Request::after(
        fixture.transform(4, "src/Child.vue", CHILD),
        Gate::Gone(fixture.file("src/Child.vue")),
    ));
    let expected = ordinary(&requests, ReplyOrder::Request);
    let speculation = speculating();
    assert_eq!(serve(requests, ReplyOrder::Request, &speculation), expected);
    assert_eq!((speculation.served(), speculation.ready_bytes()), (0, 0));
}

#[test]
fn replies_keep_request_order_around_a_prefetched_one() {
    let fixture = Fixture::new();
    for order in [ReplyOrder::Request, ReplyOrder::Ready] {
        let mut requests = fixture.open(check());
        requests.push(Request::now(fixture.transform(3, "stray/Stray.vue", STRAY)));
        requests.push(Request::after(
            fixture.transform(4, "src/Child.vue", CHILD),
            Gate::Ready(fixture.file("src/Child.vue")),
        ));
        requests.push(Request::now(fixture.transform(5, "stray/Stray.vue", STRAY)));
        let expected = ordinary(&requests, ReplyOrder::Request);
        let speculation = speculating();
        let mut replies = serve(requests, order, &speculation);
        assert_eq!(speculation.served(), 1);
        if order == ReplyOrder::Request {
            assert_eq!(ids(&replies), (1..=5).map(Value::from).collect::<Vec<_>>());
        }
        replies.sort_by_key(|body| ids(std::slice::from_ref(body))[0].as_u64());
        assert_eq!(replies, expected);
    }
}

/// Requests sent at once race the prefetch: each finds its file queued,
/// running or ready, and every reply must still be the ordinary one.
#[test]
fn racing_requests_always_answer_the_ordinary_bytes() {
    let fixture = Fixture::new();
    let mut requests = fixture.open(check());
    for round in 0..4_u64 {
        requests.push(Request::now(fixture.transform(
            3 + round * 2,
            "src/Parent.vue",
            PARENT,
        )));
        requests.push(Request::now(fixture.transform(
            4 + round * 2,
            "src/Child.vue",
            CHILD,
        )));
    }
    let expected = ordinary(&requests, ReplyOrder::Request);
    for _ in 0..8 {
        let requests = requests
            .iter()
            .map(|request| Request::now(request.body.clone()))
            .collect();
        assert_eq!(
            serve(requests, ReplyOrder::Request, &speculating()),
            expected
        );
    }
}

#[test]
fn an_editor_never_prefetches() {
    let fixture = Fixture::new();
    let mut requests = fixture.open(json!({}));
    requests.push(Request::now(fixture.transform(3, "src/Child.vue", CHILD)));
    let speculation = speculating();
    serve(requests, ReplyOrder::Request, &speculation);
    assert!(!speculation.tracks(PROJECT_HANDLE));
}

fn null_frame(result: &str) -> Vec<u8> {
    let body = cstr!(r#"{{"id":null,"jsonrpc":"2.0","result":{result}}}"#);
    let mut frame = cstr!("Content-Length: {}\r\n\r\n", body.len())
        .as_bytes()
        .to_vec();
    frame.extend_from_slice(body.as_bytes());
    frame
}

/// Speculation bookkeeping without real project settings.
type Unit = super::speculation::Speculation<()>;

fn unit() -> Unit {
    Unit::new(TYPE_SOURCE_MAX_AGE, MAX_READY_BYTES, MAX_PROJECT_FILES)
}

fn ticket(speculation: &Unit, file: &str) -> Ticket {
    let token = speculation.open("p", false).unwrap();
    // Listing may finish before or after the project resolves.
    assert_eq!(
        speculation.plan("p", token, [CompactString::from(file)]),
        None
    );
    let listed = Some(((), vec![CompactString::from(file)]));
    assert_eq!(speculation.configure("p", token, &()), listed);
    let ticket = Ticket {
        handle: "p".into(),
        token,
        file_name: file.into(),
    };
    assert!(speculation.start(&ticket, &CompactString::from("disk")));
    ticket
}

#[test]
fn a_request_waits_for_its_running_transform() {
    let speculation = unit();
    let ticket = ticket(&speculation, "/a.vue");
    let claim = speculation.claim("p", "/a.vue", "disk", false, 7, &json!("r7"));
    assert_eq!(claim, Claim::Waiting);
    let frame = null_frame(r#"{"text":""}"#);
    let (waiters, kept) = speculation.finish(&ticket, Some(frame.clone()));
    let waiter = Waiter {
        seq: 7,
        id: json!("r7"),
    };
    assert_eq!((waiters, kept.as_ref()), (vec![waiter], Some(&frame)));
    let readdressed = readdress(&frame, &json!("r7")).unwrap();
    let mut reader = Cursor::new(readdressed);
    let body = read_frame(&mut reader).unwrap().unwrap();
    assert_eq!(body, br#"{"id":"r7","jsonrpc":"2.0","result":{"text":""}}"#);
    // A waiter takes the entry: the next request transforms again.
    let again = speculation.claim("p", "/a.vue", "disk", false, 8, &json!(8));
    assert_eq!(again, Claim::Miss);
}

#[test]
fn a_running_transform_on_other_content_is_not_joined() {
    let speculation = unit();
    let ticket = ticket(&speculation, "/a.vue");
    let claim = speculation.claim("p", "/a.vue", "buffer", false, 7, &json!(7));
    assert_eq!(claim, Claim::Miss);
    let other_selectors = speculation.claim("p", "/a.vue", "disk", true, 8, &json!(8));
    assert_eq!(other_selectors, Claim::Miss);
    let (waiters, kept) = speculation.finish(&ticket, Some(null_frame("{}")));
    assert_eq!((waiters, kept), (Vec::new(), None));
}

#[test]
fn reopening_or_closing_a_project_forgets_its_replies() {
    let speculation = unit();
    let old = ticket(&speculation, "/a.vue");
    speculation.finish(&old, Some(null_frame("{}")));
    assert!(speculation.ready("p", "/a.vue"));
    // Reopening starts over; the earlier open's work is discarded.
    let fresh = ticket(&speculation, "/a.vue");
    assert_eq!(speculation.ready_bytes(), 0);
    speculation.finish(&fresh, Some(null_frame("{}")));
    speculation.close("p");
    assert_eq!(speculation.ready_bytes(), 0);
    assert_eq!(
        speculation.claim("p", "/a.vue", "disk", false, 1, &json!(1)),
        Claim::Miss
    );
}

#[test]
fn replies_over_the_memory_budget_are_dropped() {
    let speculation = Unit::new(TYPE_SOURCE_MAX_AGE, 8, MAX_PROJECT_FILES);
    let ticket = ticket(&speculation, "/a.vue");
    speculation.finish(&ticket, Some(null_frame("{}")));
    assert!(!speculation.ready("p", "/a.vue"));
    assert_eq!(speculation.ready_bytes(), 0);
}

#[test]
fn only_successful_transform_frames_are_readdressed() {
    let error = super::encode_error(&Value::Null, -32603, "Transform failed").unwrap();
    assert_eq!(readdress(&error, &json!(1)), None);
}

#[test]
fn a_file_requested_before_the_listing_is_not_prefetched() {
    let speculation = unit();
    let token = speculation.open("p", false).unwrap();
    assert_eq!(speculation.configure("p", token, &()), None);
    let claim = speculation.claim("p", "/a.vue", "buffer", false, 3, &json!(3));
    assert_eq!(claim, Claim::Miss);
    let files = [CompactString::from("/a.vue"), CompactString::from("/b.vue")];
    let queued = Some(((), vec![CompactString::from("/b.vue")]));
    assert_eq!(speculation.plan("p", token, files), queued);
}
