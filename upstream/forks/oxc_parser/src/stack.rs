//! Stack headroom for recursive descent.
//!
//! JavaScript and TypeScript nest without bound: parenthesized and object
//! expressions, parameter initializers, type arguments, type literals, blocks,
//! binding patterns and JSX children all re-enter the descent. Each level costs
//! native stack, and a Rust stack overflow aborts the process instead of
//! producing a diagnostic.
//!
//! Every nesting cycle of the grammar passes a guard. The hubs are the
//! productions most cycles share, checked on entry: an assignment
//! expression, a statement, a type and a JSX element. The cycles that bypass
//! them are guarded where they recurse: unary, `await`, prefix update, type
//! assertion and `new` operands, right-associative binary operands, type
//! operators, JSDoc non-null types, destructuring patterns and covers, nested
//! JSX fragments and class heritage. When the remaining stack drops below
//! [`RED_ZONE`], the rest of the descent moves onto a fresh [`SEGMENT_SIZE`]
//! segment, so nesting depth costs heap rather than aborting. Grammar,
//! diagnostics and recovery are unchanged; there is no nesting limit.
//!
//! A hub re-enters itself on the new segment, so its body keeps a single call
//! site and inlines exactly as before. The common path compares an address
//! in the current frame with a floor kept on the parser: no call, no
//! thread-local access. A parser starts with a provisional floor [`PROBE`]
//! below the frame that constructs it, and reads the exact floor of the stack
//! only once the descent has used that much, so shallow parses never consult
//! `stacker`.

use crate::{ParserConfig as Config, ParserImpl};

/// Stack that must remain before a guarded production proceeds in place.
///
/// One guarded step reaches the next guard within a few parser frames; this
/// matches the headroom of the compiler's other stack guards.
#[cfg(not(test))]
const RED_ZONE: usize = 512 * 1024;

/// Size of each heap segment the descent moves to when the red zone is reached.
#[cfg(not(test))]
const SEGMENT_SIZE: usize = 4 * 1024 * 1024;

/// Stack a parse may use below its first guard before the exact floor is read.
#[cfg(not(test))]
const PROBE: usize = 64 * 1024;

// Unit tests keep segments small, so a nesting cycle that misses every guard
// exhausts a segment within a few hundred levels instead of tens of thousands.
#[cfg(test)]
const RED_ZONE: usize = 64 * 1024;
#[cfg(test)]
const SEGMENT_SIZE: usize = 256 * 1024;
#[cfg(test)]
const PROBE: usize = 16 * 1024;

/// Provisional floor of a parse constructed in the caller's frame.
#[inline(always)]
pub fn entry_floor() -> usize {
    frame_address().saturating_sub(PROBE)
}

/// An address in the caller's frame, at most one frame above the stack
/// pointer. Fuzzing builds read the stack pointer instead: the address
/// sanitizer may move addressed locals onto a heap-allocated fake stack.
#[cfg(not(fuzzing))]
#[inline(always)]
fn frame_address() -> usize {
    let marker = 0u8;
    core::ptr::addr_of!(marker).addr()
}

#[cfg(fuzzing)]
#[inline(always)]
fn frame_address() -> usize {
    current_stack_pointer()
}

/// Exact floor of the stack (or stack segment) the caller is running on.
///
/// Zero disables growth: the stack limit of this thread is unknown, or the
/// stack of this target does not grow downwards.
fn exact_floor() -> usize {
    if !descending_stack() {
        return 0;
    }
    let stack_pointer = current_stack_pointer();
    stacker::remaining_stack()
        .map_or(0, |remaining| stack_pointer.saturating_sub(remaining).saturating_add(RED_ZONE))
}

psm::psm_stack_information!(
    yes {
        #[inline(always)]
        fn current_stack_pointer() -> usize {
            psm::stack_pointer() as usize
        }

        fn descending_stack() -> bool {
            psm::StackDirection::new() == psm::StackDirection::Descending
        }
    }
    no {
        #[inline(always)]
        fn current_stack_pointer() -> usize {
            usize::MAX
        }

        fn descending_stack() -> bool {
            false
        }
    }
);

impl<'a, C: Config> ParserImpl<'a, C> {
    /// Whether the next nesting step must move to a new stack segment.
    #[inline(always)]
    pub(crate) fn stack_is_low(&mut self) -> bool {
        frame_address() < self.stack_floor && self.stack_floor_reached()
    }

    /// Run `parse` on a fresh stack segment.
    #[cold]
    #[inline(never)]
    pub(crate) fn on_new_stack_segment<R>(&mut self, parse: impl FnOnce(&mut Self) -> R) -> R {
        let mut parse = Some(parse);
        let mut result = None;
        self.run_on_new_stack_segment(&mut |parser| {
            if let Some(parse) = parse.take() {
                result = Some(parse(parser));
            }
        });
        match result {
            Some(result) => result,
            None => unreachable!("the new stack segment runs its step exactly once"),
        }
    }

    /// One non-generic body for every guard, so each guard adds only a small
    /// trampoline to the binary.
    #[cold]
    #[inline(never)]
    fn run_on_new_stack_segment(&mut self, run: &mut dyn FnMut(&mut Self)) {
        stacker::grow(SEGMENT_SIZE, || {
            let outer = core::mem::replace(&mut self.stack_floor, exact_floor());
            run(self);
            self.stack_floor = outer;
        });
    }

    /// Run one nesting step of a cycle that bypasses the hubs.
    #[inline(always)]
    pub(crate) fn with_stack<R>(&mut self, parse: impl FnOnce(&mut Self) -> R) -> R {
        if self.stack_is_low() { self.on_new_stack_segment(parse) } else { parse(self) }
    }

    /// Below the provisional floor: read the exact one. True when the descent
    /// needs a new segment.
    #[cold]
    #[inline(never)]
    fn stack_floor_reached(&mut self) -> bool {
        let stack_pointer = current_stack_pointer();
        let floor = exact_floor();
        if stack_pointer >= floor {
            self.stack_floor = floor;
            return false;
        }
        true
    }
}

#[cfg(test)]
mod tests;
