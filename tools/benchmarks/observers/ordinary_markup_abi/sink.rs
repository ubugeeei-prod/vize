//! Complete capture events and a minimal allocation-free cost consumer.
use serde::{Deserialize, Serialize};
use std::cell::{Cell, RefCell};

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub struct Summary {
    pub count: u64,
    pub checksum: u32,
}
impl Summary {
    pub fn add(&mut self, other: Self) {
        self.count += other.count;
        self.checksum = self.checksum.wrapping_add(other.checksum);
    }
}
#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct Event {
    pub kind: u32,
    pub start: u32,
    pub end: u32,
    pub text: String,
}
#[derive(Default)]
pub struct Sink {
    pub recording: Cell<bool>,
    pub summary: Cell<Summary>,
    pub events: RefCell<Vec<Event>>,
}
impl Sink {
    pub fn reset(&self, recording: bool) {
        self.events.borrow_mut().clear();
        self.recording.set(recording);
        self.summary.set(Summary::default());
    }
    pub fn emit(&self, kind: u32, start: u32, end: u32, text: &str) {
        let mut row = self.summary.get();
        row.count += 1;
        for word in [kind, start, end, text.len() as u32] {
            row.checksum = (row.checksum ^ word).wrapping_mul(16_777_619);
        }
        for byte in text.bytes() {
            row.checksum = (row.checksum ^ u32::from(byte)).wrapping_mul(16_777_619);
        }
        self.summary.set(row);
        if self.recording.get() {
            self.events.borrow_mut().push(Event {
                kind,
                start,
                end,
                text: text.into(),
            });
        }
    }
}
