use super::ordered;
use std::sync::{
    Arc, Barrier,
    atomic::{AtomicUsize, Ordering},
};

fn pool(threads: usize) -> rayon::ThreadPool {
    rayon::ThreadPoolBuilder::new()
        .num_threads(threads)
        .build()
        .unwrap()
}

#[test]
fn ordered_results_compile_every_input_once_for_all_pool_sizes() {
    for threads in [1, 4, 16] {
        let pool = pool(threads);
        for count in [0, 1, 2, 31, 32, 128, 1000] {
            let calls: Vec<_> = (0..count).map(|_| AtomicUsize::new(0)).collect();
            let result = pool.install(|| {
                ordered((0..count).collect(), |input| {
                    calls[input].fetch_add(1, Ordering::Relaxed);
                    input * 3
                })
            });
            assert_eq!(
                result,
                (0..count).map(|input| input * 3).collect::<Vec<_>>()
            );
            assert!(calls.iter().all(|count| count.load(Ordering::Relaxed) == 1));
        }
    }
}

#[test]
fn every_worker_can_compile_while_another_input_is_waiting() {
    for threads in [1, 4, 16] {
        let pool = pool(threads);
        let ready = Barrier::new(threads);
        let result = pool.install(|| {
            ordered((0..threads).collect(), |_| {
                ready.wait();
                rayon::current_thread_index().unwrap()
            })
        });
        let mut workers = result;
        workers.sort_unstable();
        assert_eq!(workers, (0..threads).collect::<Vec<_>>());
    }
}

#[test]
fn nested_deliveries_and_joins_keep_the_current_pool_and_input_order() {
    for threads in [1, 4, 16] {
        let pool = pool(threads);
        let result = pool.install(|| {
            ordered((0..16).collect(), |outer| {
                let (inner, count) = rayon::join(
                    || ordered(vec![outer, outer + 1], |value| value * 2),
                    rayon::current_num_threads,
                );
                assert_eq!(count, threads);
                inner
            })
        });
        assert_eq!(
            result,
            (0..16)
                .map(|value| vec![value * 2, (value + 1) * 2])
                .collect::<Vec<_>>()
        );
    }
}

#[test]
fn a_busy_unrelated_worker_does_not_prevent_batch_completion() {
    use rayon::prelude::{IntoParallelIterator, ParallelIterator};
    use std::{sync::mpsc, time::Duration};

    for queued_delivery in [false, true] {
        let pool = pool(2);
        let (started_tx, started_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        pool.spawn(move || {
            started_tx.send(()).unwrap();
            release_rx.recv().unwrap();
        });
        started_rx.recv().unwrap();
        let (completed_tx, completed_rx) = mpsc::channel();
        std::thread::scope(|scope| {
            scope.spawn(|| {
                let result = pool.install(|| {
                    if queued_delivery {
                        ordered(vec![42], |value| value * 2)
                    } else {
                        vec![42].into_par_iter().map(|value| value * 2).collect()
                    }
                });
                completed_tx.send(result).unwrap();
            });
            let result = completed_rx.recv_timeout(Duration::from_secs(5));
            // Always release the unrelated worker before joining, including
            // on failure, so a progress regression fails without hanging CI.
            release_tx.send(()).unwrap();
            assert_eq!(result.unwrap(), vec![84]);
        });
    }
}

#[test]
fn simultaneous_batches_on_one_pool_remain_separate() {
    let pool = pool(4);
    let ready = Barrier::new(2);
    std::thread::scope(|scope| {
        let first = scope.spawn(|| {
            ready.wait();
            pool.install(|| ordered((0..128).collect(), |value| value * 2))
        });
        let second = scope.spawn(|| {
            ready.wait();
            pool.install(|| ordered((0..128).collect(), |value| value * 3))
        });
        assert_eq!(
            first.join().unwrap(),
            (0..128).map(|value| value * 2).collect::<Vec<_>>()
        );
        assert_eq!(
            second.join().unwrap(),
            (0..128).map(|value| value * 3).collect::<Vec<_>>()
        );
    });
}

struct Tracked {
    index: usize,
    drops: Arc<Vec<AtomicUsize>>,
}

impl Drop for Tracked {
    fn drop(&mut self) {
        self.drops[self.index].fetch_add(1, Ordering::Relaxed);
    }
}

#[test]
fn panic_joins_workers_drops_every_owned_input_and_returns_no_partial_rows() {
    for threads in [1, 4, 16] {
        let pool = pool(threads);
        let drops = Arc::new((0..128).map(|_| AtomicUsize::new(0)).collect::<Vec<_>>());
        let inputs = (0..128)
            .map(|index| Tracked {
                index,
                drops: Arc::clone(&drops),
            })
            .collect();
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            pool.install(|| {
                ordered(inputs, |input| {
                    assert_ne!(input.index, 3, "producer failed");
                    input
                })
            })
        }));
        assert!(result.is_err());
        assert!(drops.iter().all(|count| count.load(Ordering::Relaxed) == 1));
        assert_eq!(
            pool.install(|| ordered(vec![1, 2, 3], |value| value * 2)),
            vec![2, 4, 6]
        );
    }
}
