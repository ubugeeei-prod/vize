use super::super::{PreviousAction, PreviousActions, READER, Reader, SEALED};
use super::{actions, assert_snapshot, reader_count, set_reader_count};
use std::{
    sync::{Barrier, atomic::Ordering},
    thread,
};

#[test]
fn sealing_keeps_reserved_readers_and_removes_later_reader_updates() {
    let table = PreviousActions::new();
    table.publish(actions(1));
    let reserved = table.acquire();
    thread::scope(|scope| {
        let installer = scope.spawn(|| table.seal());
        while table.state.load(Ordering::SeqCst) & SEALED == 0 {
            thread::yield_now();
        }
        let sealed = table.acquire();
        assert_eq!(reader_count(&table), 1);
        assert_snapshot(reserved.actions(), 1);
        assert_snapshot(sealed.actions(), 1);
        drop(reserved);
        installer.join().unwrap();
        assert_eq!(reader_count(&table), 0);
        assert_snapshot(sealed.actions(), 1);
    });
}

#[test]
#[should_panic(expected = "sealed signal actions cannot be republished")]
fn a_sealed_table_rejects_republication_before_mutation() {
    let table = PreviousActions::new();
    table.publish(actions(1));
    table.seal();
    let reader = table.acquire();
    assert_snapshot(reader.actions(), 1);
    table.publish(actions(2));
}

#[test]
fn sealing_drains_old_readers_before_reclaiming_both_retry_allocations() {
    let table = PreviousActions::new();
    table.publish(actions(1));
    let retained = table.acquire();
    let old_state = table.state.load(Ordering::SeqCst);
    table.publish(actions(2));
    thread::scope(|scope| {
        let installer = scope.spawn(|| table.seal());
        while table.state.load(Ordering::SeqCst) & SEALED == 0 {
            thread::yield_now();
        }
        assert_snapshot(retained.actions(), 1);
        assert_snapshot(table.acquire().actions(), 2);
        assert!(table.reserve(old_state).is_none());
        drop(retained);
        installer.join().unwrap();
    });
    assert_eq!(reader_count(&table), 0);
    assert_snapshot(table.acquire().actions(), 2);
    // After every counted reader drained, both former generations are empty.
    // Sealed acquisitions now borrow only the distinct inline snapshot.
    for generation in [&table.first, &table.second] {
        let reclaimed = Reader {
            generation: Some(generation),
            sealed: None,
            state: &table.state,
            reserved: false,
        };
        assert!(reclaimed.actions().is_empty());
    }
    assert_snapshot(table.sealed.get().unwrap(), 2);
}

#[test]
fn a_reader_that_missed_inline_publication_retries_into_the_permanent_snapshot() {
    let table = PreviousActions::new();
    table.publish(actions(1));
    // This is the actual read path's possible `get(None)` before sealing.
    assert!(table.sealed.get().is_none());
    let observed = table.state.load(Ordering::SeqCst);
    table.seal();
    assert!(table.reserve(observed).is_none());
    let now = table.state.load(Ordering::SeqCst);
    let reader = table.reserve(now).unwrap();
    assert_snapshot(reader.actions(), 1);
    assert_eq!(reader_count(&table), 0);
    assert_eq!(
        reader.actions().as_ptr(),
        table.sealed.get().unwrap().as_ptr()
    );
}

#[test]
fn sealed_lookup_never_reserves_even_when_the_retry_counter_is_exhausted() {
    let table = PreviousActions::new();
    let saved = actions(1);
    table.publish(saved);
    table.seal();
    set_reader_count(&table, usize::MAX / READER);
    assert!(matches!(
        table.read(0),
        Some(PreviousAction::Simple(0x1010))
    ));
    assert_snapshot(table.acquire().actions(), 1);
    assert!(table.read(usize::MAX).is_none());
    assert_eq!(reader_count(&table), usize::MAX / READER);
    set_reader_count(&table, 0);
}

#[test]
fn sealing_keeps_both_older_and_current_borrows_alive_until_each_drops() {
    let table = PreviousActions::new();
    table.publish(actions(1));
    let older = table.acquire();
    table.publish(actions(2));
    let current = table.acquire();
    thread::scope(|scope| {
        let installer = scope.spawn(|| table.seal());
        while table.state.load(Ordering::SeqCst) & SEALED == 0 {
            thread::yield_now();
        }
        assert_eq!(reader_count(&table), 2);
        assert_snapshot(older.actions(), 1);
        assert_snapshot(current.actions(), 2);
        assert_snapshot(table.acquire().actions(), 2);
        drop(older);
        assert_eq!(reader_count(&table), 1);
        assert_snapshot(current.actions(), 2);
        drop(current);
        installer.join().unwrap();
    });
    assert_eq!(reader_count(&table), 0);
    assert_snapshot(table.acquire().actions(), 2);
}

#[test]
fn initializing_and_completed_inline_storage_never_make_handler_reads_wait() {
    let table = PreviousActions::new();
    table.publish(actions(1));
    let initializing = Barrier::new(2);
    let complete = Barrier::new(2);
    thread::scope(|scope| {
        // Pause the actual OnceLock initializer; handler reads use only get.
        let installer = scope.spawn(|| {
            table.sealed.get_or_init(|| {
                initializing.wait();
                complete.wait();
                actions(1)
            })
        });
        initializing.wait();
        assert!(table.sealed.get().is_none());
        let outer = table.acquire();
        let nested = table.acquire();
        assert_snapshot(outer.actions(), 1);
        assert_snapshot(nested.actions(), 1);
        assert!(matches!(
            table.read(0),
            Some(PreviousAction::Simple(0x1010))
        ));
        drop(outer);
        drop(nested);
        assert_eq!(reader_count(&table), 0);
        complete.wait();
        assert_snapshot(installer.join().unwrap(), 1);
    });
    // This is the interval after inline completion but before SEALED: reads
    // already use permanent storage, with no counted generation reservation.
    assert_eq!(table.state.load(Ordering::SeqCst) & SEALED, 0);
    assert!(matches!(
        table.read(0),
        Some(PreviousAction::Simple(0x1010))
    ));
    assert_eq!(reader_count(&table), 0);
}
