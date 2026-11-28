use super::{JobsEventCounter, Sleep, ROUNDS_UNTIL_SLEEPING};
use crate::latch::{AsCoreLatch, OnceLatch};
use crate::{join, ThreadPoolBuilder};
use std::cell::Cell;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{mpsc, Arc};
use std::time::Duration;

#[test]
fn quiescent_workers_announce_before_sleeping() {
    for threads in [1, 2, 16] {
        let sleep = Sleep::new(threads);
        let latch = OnceLatch::new();
        let mut idle: Vec<_> = (0..threads).map(|i| sleep.start_looking(i)).collect();
        for state in &mut idle {
            sleep.no_work_found(state, latch.as_core_latch(), || panic!("no sleep yet"));
            assert_eq!(state.rounds, ROUNDS_UNTIL_SLEEPING);
            assert!(state.jobs_counter.is_sleepy());
        }
        assert_eq!(sleep.counters.load(Ordering::SeqCst).sleeping_threads(), 0);
    }
}

#[test]
fn an_active_producer_keeps_the_existing_search_budget() {
    let sleep = Sleep::new(2);
    let latch = OnceLatch::new();
    let mut idle = sleep.start_looking(0);
    for round in 1..=7 {
        sleep.no_work_found(&mut idle, latch.as_core_latch(), || panic!("no sleep yet"));
        assert_eq!(idle.rounds, round);
        assert_eq!(idle.jobs_counter, JobsEventCounter::DUMMY);
    }
    let _other = sleep.start_looking(1);
    sleep.no_work_found(&mut idle, latch.as_core_latch(), || panic!("no sleep yet"));
    assert_eq!(idle.rounds, ROUNDS_UNTIL_SLEEPING);
    assert!(idle.jobs_counter.is_sleepy());
}

#[test]
fn an_injection_after_the_hint_forces_a_new_search() {
    let sleep = Sleep::new(1);
    let latch = OnceLatch::new();
    let mut idle = sleep.start_looking(0);
    sleep.no_work_found(&mut idle, latch.as_core_latch(), || panic!("no sleep yet"));
    sleep.new_injected_jobs(1, true);
    sleep.no_work_found(&mut idle, latch.as_core_latch(), || panic!("event changed"));
    assert_eq!(idle.rounds, super::ROUNDS_UNTIL_SLEEPY);
    assert_eq!(idle.jobs_counter, JobsEventCounter::DUMMY);
    assert_eq!(sleep.counters.load(Ordering::SeqCst).sleeping_threads(), 0);
}

#[test]
fn the_final_injected_queue_guard_is_still_authoritative() {
    let sleep = Sleep::new(1);
    let latch = OnceLatch::new();
    let mut idle = sleep.start_looking(0);
    sleep.no_work_found(&mut idle, latch.as_core_latch(), || panic!("no sleep yet"));
    let checked = Cell::new(false);
    sleep.no_work_found(&mut idle, latch.as_core_latch(), || {
        checked.set(true);
        true
    });
    assert!(checked.get());
    assert_eq!(idle.rounds, 0);
    assert_eq!(sleep.counters.load(Ordering::SeqCst).sleeping_threads(), 0);
    assert!(latch.as_core_latch().get_sleepy());
}

#[test]
fn injection_at_the_final_check_wakes_the_registered_sleeper() {
    for _ in 0..64 {
        let sleep = Arc::new(Sleep::new(1));
        let worker_sleep = Arc::clone(&sleep);
        let (reached, queue_check) = mpsc::channel();
        let (done, completed) = mpsc::channel();
        let worker = std::thread::spawn(move || {
            let latch = OnceLatch::new();
            let mut idle = worker_sleep.start_looking(0);
            worker_sleep.no_work_found(&mut idle, latch.as_core_latch(), || unreachable!());
            worker_sleep.no_work_found(&mut idle, latch.as_core_latch(), || {
                reached.send(()).unwrap();
                false
            });
            assert_eq!(idle.rounds, 0);
            done.send(()).unwrap();
        });
        queue_check
            .recv_timeout(Duration::from_secs(5))
            .expect("registered sleeper");
        // Notification can arrive before or after the worker blocks. The
        // existing sleeping-state mutex must cover both orderings.
        sleep.new_injected_jobs(1, true);
        completed
            .recv_timeout(Duration::from_secs(5))
            .expect("injection wakeup");
        worker.join().unwrap();
        assert_eq!(sleep.counters.load(Ordering::SeqCst).sleeping_threads(), 0);
    }
}

fn nested(depth: u32) -> usize {
    if depth == 0 {
        return 1;
    }
    let (left, right) = join(|| nested(depth - 1), || nested(depth - 1));
    left + right
}

#[test]
fn external_injections_nested_joins_broadcast_and_shutdown_complete() {
    // The completion channel is only a deadlock guard, never a performance gate.
    for threads in [1, 2, 16] {
        let (done, receive) = mpsc::channel();
        let run = std::thread::spawn(move || {
            let exited = Arc::new(AtomicUsize::new(0));
            for _ in 0..8 {
                let exits = Arc::clone(&exited);
                let pool = ThreadPoolBuilder::new()
                    .num_threads(threads)
                    .exit_handler(move |_| {
                        exits.fetch_add(1, Ordering::SeqCst);
                    })
                    .build()
                    .unwrap();
                for _ in 0..32 {
                    // Let workers reach the idle path between external jobs.
                    std::thread::yield_now();
                    assert_eq!(pool.install(|| nested(5)), 32);
                    let mut workers = pool.broadcast(|context| context.index());
                    workers.sort_unstable();
                    assert_eq!(workers, (0..threads).collect::<Vec<_>>());
                    let count = AtomicUsize::new(0);
                    pool.scope_fifo(|scope| {
                        for _ in 0..64 {
                            scope.spawn_fifo(|_| {
                                count.fetch_add(1, Ordering::SeqCst);
                            });
                        }
                    });
                    assert_eq!(count.load(Ordering::SeqCst), 64);
                }
                std::thread::scope(|scope| {
                    for _ in 0..4 {
                        let pool = &pool;
                        scope.spawn(move || {
                            for _ in 0..16 {
                                assert_eq!(pool.install(|| nested(4)), 16);
                            }
                        });
                    }
                });
                drop(pool);
            }
            // Pool drop initiates shutdown; observe every exit callback.
            while exited.load(Ordering::SeqCst) < 8 * threads {
                std::thread::yield_now();
            }
            done.send(()).unwrap();
        });
        receive
            .recv_timeout(Duration::from_secs(30))
            .expect("worker progress and shutdown");
        run.join().unwrap();
    }
}
