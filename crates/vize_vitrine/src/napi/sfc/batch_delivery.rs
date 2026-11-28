//! Deliver one call's owned inputs without a recursive work-stealing tree.

use std::sync::Mutex;

/// One ordinary stealable delivery job is offered per pool worker. The queue
/// lock covers only moving the next owned input; compilation, including any
/// nested parallel work or shared-type wait, happens after it is released.
///
/// Jobs keep owned rows with their original indices. Scope joins every
/// job before rows are sorted into input order. On panic, Rayon
/// propagates only after joining, and normal drops reclaim inputs and results;
/// a partially initialized output can never leave this function.
pub(super) fn ordered<T: Send, R: Send>(
    inputs: Vec<T>,
    operation: impl Fn(T) -> R + Sync,
) -> Vec<R> {
    // Indexed collection also observes the current pool for an empty input.
    let workers = rayon::current_num_threads();
    if inputs.is_empty() {
        return Vec::new();
    }
    let pending = Mutex::new(inputs.into_iter().enumerate());
    let mut parts: Vec<Vec<(usize, R)>> = (0..workers).map(|_| Vec::new()).collect();
    rayon::scope(|scope| {
        for part in &mut parts {
            let pending = &pending;
            let operation = &operation;
            scope.spawn(move |_| {
                loop {
                    let next = {
                        pending
                            .lock()
                            .unwrap_or_else(std::sync::PoisonError::into_inner)
                            .next()
                    };
                    let Some((index, input)) = next else {
                        break;
                    };
                    part.push((index, operation(input)));
                }
            });
        }
    });
    let mut rows: Vec<_> = parts.into_iter().flatten().collect();
    rows.sort_unstable_by_key(|(index, _)| *index);
    rows.into_iter().map(|(_, result)| result).collect()
}

#[cfg(test)]
mod tests;
