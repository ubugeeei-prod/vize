//! Opening a project touches only that project's prefetched replies; stale
//! replies of any project leave as the next reply is stored.

use std::time::Duration;

use vize_shared_lib::{String as CompactString, cstr};

use super::speculation::{MAX_PROJECT_FILES, MAX_READY_BYTES, Speculation, Ticket};

type Unit = Speculation<()>;

fn frame() -> Vec<u8> {
    let body = r#"{"id":null,"jsonrpc":"2.0","result":{}}"#;
    let mut frame = cstr!("Content-Length: {}\r\n\r\n", body.len())
        .as_bytes()
        .to_vec();
    frame.extend_from_slice(body.as_bytes());
    frame
}

/// Open `handle` and finish one prefetched reply for `/a.vue` in it.
fn ready(speculation: &Unit, handle: &str) {
    let token = speculation.open(handle, false).unwrap();
    let file = CompactString::from("/a.vue");
    speculation.configure(handle, token, &());
    speculation.plan(handle, token, [file.clone()]);
    let ticket = Ticket {
        handle: handle.into(),
        token,
        file_name: file,
    };
    assert!(speculation.start(&ticket, &CompactString::from("disk")));
    assert_eq!(
        speculation.finish(&ticket, Some(frame())),
        (Vec::new(), None)
    );
}

#[test]
fn opening_a_project_keeps_every_other_projects_replies() {
    let speculation = Unit::new(Duration::from_secs(60), MAX_READY_BYTES, MAX_PROJECT_FILES);
    ready(&speculation, "p1");
    ready(&speculation, "p2");
    // Reopening frees only the reopened project's reply.
    speculation.open("p1", false).unwrap();
    let held = [
        speculation.ready("p1", "/a.vue"),
        speculation.ready("p2", "/a.vue"),
    ];
    assert_eq!(held, [false, true]);
    assert_eq!(speculation.ready_bytes(), frame().len());
}

#[test]
fn storing_a_reply_sweeps_stale_replies_of_any_project() {
    // Every reply is stale at once, and the budget holds only one.
    let speculation = Unit::new(Duration::ZERO, frame().len(), MAX_PROJECT_FILES);
    ready(&speculation, "p1");
    assert!(speculation.ready("p1", "/a.vue"));
    // An open leaves the stale reply alone; the next stored reply sweeps it.
    speculation.open("p2", false).unwrap();
    assert!(speculation.ready("p1", "/a.vue"));
    ready(&speculation, "p3");
    let held = [
        speculation.ready("p1", "/a.vue"),
        speculation.ready("p3", "/a.vue"),
    ];
    assert_eq!(held, [false, true]);
    assert_eq!(speculation.ready_bytes(), frame().len());
}
