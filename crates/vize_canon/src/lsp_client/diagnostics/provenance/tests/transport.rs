use std::io::{self, Read};

/// Retry at the underlying read, so the SDK retains a partially read header.
/// Retrying `read_frame` itself would discard bytes already consumed by it.
pub(super) struct RetryInterrupted<R>(pub(super) R);

impl<R: Read> Read for RetryInterrupted<R> {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        loop {
            match self.0.read(buffer) {
                Err(error) if error.kind() == io::ErrorKind::Interrupted => {}
                result => return result,
            }
        }
    }
}

#[test]
fn interruptions_preserve_partial_frames_and_the_complete_release_history() {
    use super::{PeerExitReason, fixture, request_frames, serve_peer};
    use serde_json::json;
    use std::io::{BufReader, Cursor};
    use std::sync::mpsc;

    struct Interrupting<R> {
        reader: R,
        interrupt_next: bool,
    }
    impl<R: Read> Read for Interrupting<R> {
        fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
            self.interrupt_next = !self.interrupt_next;
            if self.interrupt_next {
                Err(io::Error::from(io::ErrorKind::Interrupted))
            } else {
                let length = buffer.len().min(1);
                self.reader.read(&mut buffer[..length])
            }
        }
    }

    let requests = vec![
        json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}),
        json!({"jsonrpc":"2.0","id":2,"method":"updateSnapshot",
            "params":{"openProject":"/workspace/tsconfig.json"}}),
        json!({"jsonrpc":"2.0","id":3,"method":"release",
            "params":{"snapshot":super::SNAPSHOT}}),
    ];
    // Interrupt before every byte, including the middle of headers and bodies.
    let mut reader = BufReader::with_capacity(
        1,
        RetryInterrupted(Interrupting {
            reader: Cursor::new(request_frames(&requests)),
            interrupt_next: false,
        }),
    );
    let (complete, received) = mpsc::sync_channel(1);
    complete.send(true).unwrap();
    let mut replies = Vec::new();
    let peer = serve_peer(&mut reader, &mut replies, &fixture(), None, &received);
    assert_eq!(peer.observed, requests);
    assert!(matches!(peer.reason, PeerExitReason::ReleaseAcknowledged));
    let mut replies = Cursor::new(replies);
    for id in 1..=3 {
        let bytes = corsa::jsonrpc::read_frame(&mut replies).unwrap();
        let reply: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        assert_eq!(reply["id"], id);
        if id == 3 {
            assert_eq!(reply, json!({"jsonrpc":"2.0","id":3,"result":null}));
        }
    }
}

#[test]
fn an_actual_read_error_is_returned_unchanged_without_retry() {
    struct Broken(usize);
    impl Read for Broken {
        fn read(&mut self, _buffer: &mut [u8]) -> io::Result<usize> {
            self.0 += 1;
            Err(io::Error::new(
                io::ErrorKind::BrokenPipe,
                "original peer failure",
            ))
        }
    }
    let mut reader = RetryInterrupted(Broken(0));
    let error = reader.read(&mut [0]).unwrap_err();
    assert_eq!(error.kind(), io::ErrorKind::BrokenPipe);
    assert_eq!(error.to_string(), "original peer failure");
    assert_eq!(reader.0.0, 1);
}
