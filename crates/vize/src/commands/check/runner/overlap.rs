//! Overlapping each program's native check with the next program's preparation.

use std::path::PathBuf;
use std::sync::{Condvar, Mutex, MutexGuard, mpsc};
use std::thread::ScopedJoinHandle;

struct CompletionSignal {
    index: usize,
    sender: mpsc::Sender<usize>,
}

impl Drop for CompletionSignal {
    fn drop(&mut self) {
        let _ = self.sender.send(self.index);
    }
}

/// The stages of one program after its serial preparation, each run on the
/// program's own thread.
pub(super) struct ProgramStages<Build, Key, Publish, Check> {
    /// Turn a preparation into a checkable program; receives the item's
    /// result index. An error ends the item with it.
    pub(super) build: Build,
    /// Programs with the same key take turns, in order.
    pub(super) key: Key,
    /// Runs outside the check limit, so a later preparation that waits for
    /// what it publishes never queues behind checks. A result ends the item.
    pub(super) publish: Publish,
    /// Runs in one of the `program_concurrency` check slots.
    pub(super) check: Check,
}

/// Prepare `items` in order and run the rest of each item on its own thread
/// while the next item prepares: build, then publish, then check. Checks take
/// one of `program_concurrency` slots, the upper bound on checks this run may
/// overlap, so every program shares one machine budget. Prepared items wait
/// in flight up to one machine width beyond that. Items with the same key take
/// turns, in order, from publishing on. Results keep item order; a preparation
/// error stops preparing.
pub(super) fn prepare_and_check_overlapped<T, P, B, R, E>(
    items: Vec<T>,
    program_concurrency: usize,
    mut prepare: impl FnMut(T, usize) -> Result<Option<P>, E>,
    stages: ProgramStages<
        impl Fn(P, usize) -> Result<B, R> + Sync,
        impl Fn(&B) -> PathBuf + Sync,
        impl Fn(&B) -> Option<R> + Sync,
        impl Fn(B) -> R + Sync,
    >,
) -> (Vec<R>, Option<E>)
where
    P: Send,
    R: Send,
{
    let program_concurrency = program_concurrency.max(1);
    let in_flight_limit = program_concurrency
        + std::thread::available_parallelism().map_or(1, std::num::NonZero::get);
    let slots = CheckSlots::new(program_concurrency);
    let turns = KeyTurns::default();
    let (stages, slots, turns) = (&stages, &slots, &turns);
    std::thread::scope(|scope| {
        let (completion_sender, completion_receiver) = mpsc::channel();
        let mut results = Vec::new();
        let mut running: Vec<(usize, ScopedJoinHandle<'_, R>)> = Vec::new();
        let mut error = None;
        for item in items {
            let prepared = match prepare(item, program_concurrency) {
                Ok(Some(prepared)) => prepared,
                Ok(None) => continue,
                Err(failure) => {
                    error = Some(failure);
                    break;
                }
            };
            while running.len() >= in_flight_limit {
                let finished = loop {
                    let completed_index = match completion_receiver.recv() {
                        Ok(completed_index) => completed_index,
                        // Every running handle owns a sender. Disconnection is
                        // only possible after they are all gone, so this is a
                        // defensive shutdown fallback rather than admission.
                        Err(_) => break 0,
                    };
                    if let Some(position) = running
                        .iter()
                        .position(|(index, _)| *index == completed_index)
                    {
                        break position;
                    }
                };
                let (index, handle) = running.remove(finished);
                finish(&mut results, index, handle);
            }
            let index = results.len();
            turns.add();
            let sender = completion_sender.clone();
            running.push((
                index,
                scope.spawn(move || {
                    let _completion = CompletionSignal { index, sender };
                    let _turn = KeyTurn { turns, index };
                    let built = match (stages.build)(prepared, index) {
                        Ok(built) => built,
                        Err(result) => return result,
                    };
                    turns.wait_for_turn(index, (stages.key)(&built));
                    if let Some(published) = (stages.publish)(&built) {
                        return published;
                    }
                    let _slot = slots.acquire();
                    (stages.check)(built)
                }),
            ));
            results.push(None);
        }
        for (index, handle) in running {
            finish(&mut results, index, handle);
        }
        (results.into_iter().flatten().collect(), error)
    })
}

/// Lines each item writes to stderr while it builds, printed in item order
/// whatever order the builds finish in. Every item writes once, even nothing.
#[derive(Default)]
pub(super) struct OrderedStderr {
    pending: Mutex<(
        usize,
        std::collections::BTreeMap<usize, Vec<vize_l0::String>>,
    )>,
}

impl OrderedStderr {
    pub(super) fn write_in_order(&self, index: usize, lines: Vec<vize_l0::String>) {
        let mut pending = self
            .pending
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let (next, waiting) = &mut *pending;
        waiting.insert(index, lines);
        while let Some(lines) = waiting.remove(next) {
            for line in lines {
                eprintln!("{line}");
            }
            *next += 1;
        }
    }
}

/// Each item's key once built, and whether it finished.
#[derive(Default)]
struct KeyTurns {
    items: Mutex<Vec<ItemTurn>>,
    changed: Condvar,
}

#[derive(Default)]
struct ItemTurn {
    /// `None` until built; `Some(None)` when it ended without a key.
    key: Option<Option<PathBuf>>,
    finished: bool,
}

/// Marks its item finished, and keyless if it never got a key, on any exit.
struct KeyTurn<'a> {
    turns: &'a KeyTurns,
    index: usize,
}

impl KeyTurns {
    fn lock(&self) -> MutexGuard<'_, Vec<ItemTurn>> {
        self.items
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner)
    }

    fn add(&self) {
        self.lock().push(ItemTurn::default());
    }

    /// Record `index`'s key, then wait until every earlier item has one and
    /// the latest earlier item with the same key has finished.
    fn wait_for_turn(&self, index: usize, key: PathBuf) {
        let mut items = self.lock();
        if let Some(item) = items.get_mut(index) {
            item.key = Some(Some(key.clone()));
        }
        self.changed.notify_all();
        loop {
            let earlier = items.get(..index).unwrap_or_default();
            let all_keyed = earlier.iter().all(|item| item.key.is_some());
            let previous_finished = earlier
                .iter()
                .rev()
                .find(|item| item.key.as_ref().and_then(Option::as_ref) == Some(&key))
                .is_none_or(|item| item.finished);
            if all_keyed && previous_finished {
                return;
            }
            items = self
                .changed
                .wait(items)
                .unwrap_or_else(std::sync::PoisonError::into_inner);
        }
    }
}

impl Drop for KeyTurn<'_> {
    fn drop(&mut self) {
        let mut items = self.turns.lock();
        if let Some(item) = items.get_mut(self.index) {
            item.key.get_or_insert(None);
            item.finished = true;
        }
        self.turns.changed.notify_all();
    }
}

/// Check admission: at most `available` checks hold a slot at once.
struct CheckSlots {
    available: Mutex<usize>,
    released: Condvar,
}

struct CheckSlot<'a>(&'a CheckSlots);

impl CheckSlots {
    fn new(available: usize) -> Self {
        Self {
            available: Mutex::new(available),
            released: Condvar::new(),
        }
    }

    fn acquire(&self) -> CheckSlot<'_> {
        let mut available = self
            .available
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        while *available == 0 {
            available = self
                .released
                .wait(available)
                .unwrap_or_else(std::sync::PoisonError::into_inner);
        }
        *available -= 1;
        CheckSlot(self)
    }
}

impl Drop for CheckSlot<'_> {
    fn drop(&mut self) {
        *self
            .0
            .available
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner) += 1;
        self.0.released.notify_one();
    }
}

fn finish<R>(results: &mut [Option<R>], index: usize, handle: ScopedJoinHandle<'_, R>) {
    let result = handle
        .join()
        .unwrap_or_else(|panic| std::panic::resume_unwind(panic));
    if let Some(slot) = results.get_mut(index) {
        *slot = Some(result);
    }
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
    use std::sync::mpsc;
    use std::time::Duration;

    use super::{ProgramStages, prepare_and_check_overlapped};

    /// Items that are ready to check as prepared.
    fn run<T, P: Send, R: Send, E>(
        items: Vec<T>,
        program_concurrency: usize,
        prepare: impl FnMut(T, usize) -> Result<Option<P>, E>,
        key: impl Fn(&P) -> PathBuf + Sync,
        publish: impl Fn(&P) -> Option<R> + Sync,
        check: impl Fn(P) -> R + Sync,
    ) -> (Vec<R>, Option<E>) {
        prepare_and_check_overlapped(
            items,
            program_concurrency,
            prepare,
            ProgramStages {
                build: |prepared, _| Ok(prepared),
                key,
                publish,
                check,
            },
        )
    }

    #[test]
    fn a_check_runs_while_the_next_program_prepares() {
        let (prepared_second, second_prepared) = mpsc::channel();
        let second_prepared = Mutex::new(second_prepared);
        let (results, error) = run(
            vec![0, 1],
            2,
            |item: usize, concurrency| {
                assert_eq!(concurrency, 2);
                if item == 1 {
                    prepared_second.send(()).unwrap();
                }
                Ok::<_, ()>(Some(item))
            },
            |item| PathBuf::from(if *item == 0 { "first" } else { "second" }),
            |_| None,
            |item| {
                item != 0
                    || second_prepared
                        .lock()
                        .unwrap()
                        .recv_timeout(Duration::from_secs(10))
                        .is_ok()
            },
        );
        assert_eq!((results, error), (vec![true, true], None));
    }

    #[test]
    fn checks_sharing_a_root_take_turns_and_results_keep_order() {
        let first_done = AtomicBool::new(false);
        let prepared = Mutex::new(Vec::new());
        let (results, error) = run(
            vec![0, 1, 2, 3],
            4,
            |item: usize, concurrency| {
                assert_eq!(concurrency, 4);
                prepared.lock().unwrap().push(item);
                match item {
                    2 => Ok(None),
                    3 => Err("failed"),
                    _ => Ok(Some(item)),
                }
            },
            |_| PathBuf::from("shared"),
            |_| None,
            |item| {
                if item == 0 {
                    std::thread::sleep(Duration::from_millis(50));
                    first_done.store(true, Ordering::SeqCst);
                }
                (item, first_done.load(Ordering::SeqCst))
            },
        );
        assert_eq!(results, vec![(0, true), (1, true)]);
        assert_eq!(error, Some("failed"));
        assert_eq!(*prepared.lock().unwrap(), vec![0, 1, 2, 3]);
    }

    #[test]
    fn checks_stay_within_the_program_limit() {
        let active = AtomicUsize::new(0);
        let peak = AtomicUsize::new(0);
        let (started_sender, started_receiver) = mpsc::channel();
        let (release_sender, release_receiver) = mpsc::channel();
        let release_receiver = Mutex::new(release_receiver);
        let coordinator = std::thread::spawn(move || {
            let both_started = (0..2).all(|_| {
                started_receiver
                    .recv_timeout(Duration::from_secs(10))
                    .is_ok()
            });
            for _ in 0..4 {
                let _ = release_sender.send(());
            }
            both_started
        });
        let (results, error) = run(
            vec![0, 1, 2, 3],
            2,
            |item, concurrency| {
                assert_eq!(concurrency, 2);
                Ok::<_, ()>(Some(item))
            },
            |item| PathBuf::from(item.to_string()),
            |_| None,
            |item| {
                let current = active.fetch_add(1, Ordering::SeqCst) + 1;
                peak.fetch_max(current, Ordering::SeqCst);
                let _ = started_sender.send(());
                release_receiver
                    .lock()
                    .unwrap()
                    .recv_timeout(Duration::from_secs(10))
                    .unwrap();
                active.fetch_sub(1, Ordering::SeqCst);
                item
            },
        );
        assert!(coordinator.join().unwrap());
        assert_eq!(results, [0, 1, 2, 3]);
        assert_eq!(error, None);
        assert_eq!(peak.load(Ordering::SeqCst), 2);
    }

    /// A preparation may wait for what an earlier item publishes while every
    /// check slot is taken: publishing runs outside the check limit.
    #[test]
    fn publishing_does_not_queue_behind_checks() {
        let (published_sender, published_receiver) = mpsc::channel();
        let published_sender = Mutex::new(published_sender);
        let (prepared_last, last_prepared) = mpsc::channel();
        let last_prepared = Mutex::new(last_prepared);
        let (results, error) = run(
            vec![0, 1, 2],
            1,
            |item: usize, _| {
                if item == 2 {
                    published_receiver
                        .recv_timeout(Duration::from_secs(10))
                        .map_err(|_| "publication never arrived")?;
                    prepared_last.send(()).unwrap();
                }
                Ok::<_, &str>(Some(item))
            },
            |item| PathBuf::from(item.to_string()),
            |item| {
                if *item == 1 {
                    published_sender.lock().unwrap().send(()).unwrap();
                }
                None
            },
            |item| {
                item != 0
                    || last_prepared
                        .lock()
                        .unwrap()
                        .recv_timeout(Duration::from_secs(10))
                        .is_ok()
            },
        );
        assert_eq!((results, error), (vec![true, true, true], None));
    }

    /// A failed publication is the item's result; its check never runs.
    #[test]
    fn a_failed_publication_skips_the_check() {
        let checked = Mutex::new(Vec::new());
        let (results, error) = run(
            vec![0, 1],
            2,
            |item: usize, _| Ok::<_, ()>(Some(item)),
            |item| PathBuf::from(item.to_string()),
            |item| (*item == 0).then_some(Err("emit failed")),
            |item| {
                checked.lock().unwrap().push(item);
                Ok(item)
            },
        );
        assert_eq!(results, [Err("emit failed"), Ok(1)]);
        assert_eq!(error, None);
        assert_eq!(*checked.lock().unwrap(), [1]);
    }

    /// Building runs on the item's thread, so it overlaps the next
    /// preparation; a failed build is the item's result, and the next item
    /// with its key still takes its turn.
    #[test]
    fn builds_overlap_preparation_and_a_failed_build_ends_its_item() {
        let (prepared_last, last_prepared) = mpsc::channel();
        let last_prepared = Mutex::new(last_prepared);
        let built = Mutex::new(Vec::new());
        let (results, error) = prepare_and_check_overlapped(
            vec![0, 1, 2],
            1,
            |item: usize, _| {
                if item == 2 {
                    prepared_last.send(()).unwrap();
                }
                Ok::<_, ()>(Some(item))
            },
            ProgramStages {
                build: |item: usize, index| {
                    assert_eq!(item, index);
                    if item == 0 {
                        // The last item prepares while this one builds.
                        last_prepared
                            .lock()
                            .unwrap()
                            .recv_timeout(Duration::from_secs(10))
                            .unwrap();
                    }
                    built.lock().unwrap().push(item);
                    if item == 1 {
                        Err(Err("build failed"))
                    } else {
                        Ok(item)
                    }
                },
                key: |_: &usize| PathBuf::from("shared"),
                publish: |_: &usize| None,
                check: |item: usize| Ok(item),
            },
        );
        assert_eq!(results, [Ok(0), Err("build failed"), Ok(2)]);
        assert_eq!(error, None);
        assert_eq!(built.lock().unwrap().len(), 3);
    }

    /// Items sharing a key take turns in item order even when a later one
    /// is built first.
    #[test]
    fn shared_keys_take_turns_in_item_order_whatever_builds_first() {
        let order = Mutex::new(Vec::new());
        let (release_first, first_released) = mpsc::channel::<()>();
        let first_released = Mutex::new(first_released);
        let release_first = Mutex::new(release_first);
        let (results, error) = prepare_and_check_overlapped(
            vec![0, 1, 2],
            3,
            |item: usize, _| Ok::<_, ()>(Some(item)),
            ProgramStages {
                build: |item: usize, _| {
                    if item == 0 {
                        let _ = first_released
                            .lock()
                            .unwrap()
                            .recv_timeout(Duration::from_millis(200));
                    }
                    Ok::<_, usize>(item)
                },
                key: |item: &usize| PathBuf::from(if *item == 1 { "other" } else { "shared" }),
                publish: |item: &usize| {
                    order.lock().unwrap().push(*item);
                    if *item == 1 {
                        let _ = release_first.lock().unwrap().send(());
                    }
                    None
                },
                check: |item: usize| item,
            },
        );
        assert_eq!((results, error), (vec![0, 1, 2], None));
        let order = order.into_inner().unwrap();
        let position = |item| order.iter().position(|seen| *seen == item).unwrap();
        assert!(position(0) < position(2), "{order:?}");
    }
}
