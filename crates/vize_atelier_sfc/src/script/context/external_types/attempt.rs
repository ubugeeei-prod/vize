//! A value one worker computes for every worker, unless computing it fails.

use std::sync::{Mutex, OnceLock, PoisonError};

/// A cell filled by the first successful attempt. Workers that ask while an
/// attempt runs wait for it instead of repeating it. A failed attempt leaves
/// the cell empty, so the next worker that asks tries again: a file that
/// could not be read once is not unreadable for the rest of the batch.
pub(super) struct Attempted<T> {
    value: OnceLock<T>,
    attempting: Mutex<()>,
}

impl<T> Default for Attempted<T> {
    fn default() -> Self {
        Self {
            value: OnceLock::new(),
            attempting: Mutex::new(()),
        }
    }
}

impl<T> Attempted<T> {
    pub(super) fn get(&self) -> Option<&T> {
        self.value.get()
    }

    /// The kept value, or the outcome of `attempt`: its value is kept, its
    /// error goes to this caller alone.
    pub(super) fn get_or_attempt<E>(
        &self,
        attempt: impl FnOnce() -> Result<T, E>,
    ) -> Result<&T, E> {
        if let Some(value) = self.value.get() {
            return Ok(value);
        }
        let _attempting = self
            .attempting
            .lock()
            .unwrap_or_else(PoisonError::into_inner);
        if let Some(value) = self.value.get() {
            return Ok(value);
        }
        let value = attempt()?;
        Ok(self.value.get_or_init(|| value))
    }
}

#[cfg(test)]
mod tests {
    use super::Attempted;
    use std::sync::{
        Barrier,
        atomic::{AtomicUsize, Ordering},
    };

    #[test]
    fn a_failed_producer_allows_one_successful_retry_for_concurrent_consumers() {
        let cell = Attempted::<usize>::default();
        let ready = Barrier::new(16);
        let tries = AtomicUsize::new(0);
        std::thread::scope(|scope| {
            let threads: Vec<_> = (0..16)
                .map(|_| {
                    scope.spawn(|| {
                        ready.wait();
                        cell.get_or_attempt(|| {
                            if tries.fetch_add(1, Ordering::Relaxed) == 0 {
                                Err(())
                            } else {
                                Ok(42)
                            }
                        })
                        .copied()
                    })
                })
                .collect();
            let rows: Vec<_> = threads
                .into_iter()
                .map(|thread| thread.join().unwrap())
                .collect();
            assert_eq!(rows.iter().filter(|value| value.is_err()).count(), 1);
            assert_eq!(rows.iter().filter(|value| **value == Ok(42)).count(), 15);
        });
        assert_eq!(tries.load(Ordering::Relaxed), 2);
        assert_eq!(cell.get(), Some(&42));
    }

    #[test]
    fn a_panicking_producer_does_not_poison_future_singleflight_attempts() {
        let cell = Attempted::<usize>::default();
        let ready = Barrier::new(16);
        let tries = AtomicUsize::new(0);
        std::thread::scope(|scope| {
            let threads: Vec<_> = (0..16)
                .map(|_| {
                    scope.spawn(|| {
                        ready.wait();
                        std::panic::catch_unwind(|| {
                            cell.get_or_attempt(|| {
                                assert_ne!(
                                    tries.fetch_add(1, Ordering::Relaxed),
                                    0,
                                    "producer failed"
                                );
                                Ok::<_, ()>(42)
                            })
                            .copied()
                        })
                    })
                })
                .collect();
            let rows: Vec<_> = threads
                .into_iter()
                .map(|thread| thread.join().unwrap())
                .collect();
            assert_eq!(rows.iter().filter(|value| value.is_err()).count(), 1);
            assert_eq!(
                rows.iter()
                    .filter(|value| matches!(value, Ok(Ok(42))))
                    .count(),
                15
            );
        });
        assert_eq!(tries.load(Ordering::Relaxed), 2);
        assert_eq!(cell.get(), Some(&42));
    }
}
