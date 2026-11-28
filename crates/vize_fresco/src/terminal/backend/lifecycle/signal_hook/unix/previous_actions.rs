//! Bounded publication of the saved actions a signal handler reads.
//!
//! A failed installation can restore every action while an earlier handler is
//! still running. Reusing one mutable table after rollback therefore races.
//! Publications reuse two bounded table allocations. Reusing an older
//! generation waits for readers to drain before replacing it. A reader
//! reserves the observed publication and validates it before borrowing any
//! bytes. Successful installation copies the table into permanent inline
//! storage, drains readers and reclaims both temporary allocations. Subsequent
//! handlers read that immutable snapshot without updating a reader counter. Only
//! the installer waits, and no guard crosses a foreign callback.

use std::{
    cell::UnsafeCell,
    sync::{
        OnceLock,
        atomic::{AtomicUsize, Ordering},
    },
};

use super::SUPERVISED_SIGNALS;

#[cfg(test)]
mod tests;

type Actions = [libc::sigaction; SUPERVISED_SIGNALS.len()];

const CURRENT: usize = 1;
const FIRST: usize = 2;
const SECOND: usize = 4;
const SEALED: usize = 8;
const FLAGS: usize = CURRENT | FIRST | SECOND | SEALED;
const READER: usize = FLAGS + 1;

struct Generation {
    actions: UnsafeCell<Option<Box<Actions>>>,
}

impl Generation {
    const fn new() -> Self {
        Self {
            actions: UnsafeCell::new(None),
        }
    }
}

pub(super) struct PreviousActions {
    first: Generation,
    second: Generation,
    // Low four bits are publication flags; remaining bits count reservations.
    // Updating flags must preserve concurrent reservations in this same word.
    state: AtomicUsize,
    sealed: OnceLock<Actions>,
}

impl PreviousActions {
    pub(super) const fn new() -> Self {
        Self {
            first: Generation::new(),
            second: Generation::new(),
            state: AtomicUsize::new(0),
            sealed: OnceLock::new(),
        }
    }

    fn generation(&self, current: bool) -> &Generation {
        if current { &self.second } else { &self.first }
    }

    /// Publication and sealing share `SIGNAL_HOOK_INSTALLATION`.
    /// Reuse an inactive allocation; at most two fixed allocations exist.
    pub(super) fn publish(&self, previous: Actions) -> Reader<'_> {
        let state = self.state.load(Ordering::SeqCst) & FLAGS;
        assert_eq!(
            state & SEALED,
            0,
            "sealed signal actions cannot be republished"
        );
        let next = state & CURRENT == 0;
        let initialized = if next { SECOND } else { FIRST };
        let previous = match self.replace_generation(state, next, None) {
            Some(mut allocation) => {
                *allocation = previous;
                allocation
            }
            None => Box::new(previous),
        };
        drop(self.replace_generation(state, next, Some(previous)));
        self.state
            .try_update(Ordering::SeqCst, Ordering::SeqCst, |word| {
                (word & FLAGS == state)
                    .then_some((word & !FLAGS) | ((state | initialized) ^ CURRENT))
            })
            .expect("publication preserves every concurrent reservation");
        self.acquire()
    }

    /// Publish permanent inline storage, then drain and free both retry tables.
    pub(super) fn seal(&self, published: Reader<'_>) {
        let state = self.state.load(Ordering::SeqCst) & FLAGS;
        assert_eq!(state & SEALED, 0, "signal actions already sealed");
        assert!(
            std::ptr::eq(published.state, &self.state),
            "publisher belongs to this table"
        );
        assert!(
            published.reserved
                && published.sealed.is_none()
                && published.generation.is_some_and(|generation| std::ptr::eq(
                    generation,
                    self.generation(state & CURRENT != 0)
                )),
            "current publication required"
        );
        assert!(self.sealed.get().is_none(), "signal actions already sealed");
        self.sealed.get_or_init(|| {
            *published
                .array_actions()
                .expect("complete published signal actions")
        });
        // The existing publication guard pins the complete table while it is
        // copied. Release our reservation before publishing SEALED/draining.
        drop(published);
        let state = self.state.fetch_or(SEALED, Ordering::SeqCst) | SEALED;
        // SEALED acquisitions use the permanent snapshot, including callers
        // that missed `sealed.get` just before publication. Draining reserved
        // readers therefore also permits reclaiming the former current table.
        for second in [false, true] {
            drop(self.replace_generation(state, second, None));
        }
    }

    fn replace_generation(
        &self,
        state: usize,
        second: bool,
        previous: Option<Box<Actions>>,
    ) -> Option<Box<Actions>> {
        let initialized = if second { SECOND } else { FIRST };
        if state & initialized != 0 {
            let mut spins = 0_u8;
            while self.state.load(Ordering::SeqCst) & !FLAGS != 0 {
                if spins < 64 {
                    spins = spins.saturating_add(1);
                    std::hint::spin_loop();
                } else {
                    std::thread::yield_now();
                }
            }
        }
        // SAFETY: the installation mutex serializes publication and sealing.
        // The inactive generation has never been published (initial readers
        // borrow no generation), or every previously validated reader drained.
        // Late reservations validate the publication again before reading: they
        // reject an inactive generation, or see the complete publication below.
        // Sealing rejects all future publishers and redirects acquisitions to
        // the permanent inline snapshot before reclaiming either allocation.
        // Only seal may select the former current generation, after publishing
        // SEALED and draining every previously validated counted reader.
        let generation = self.generation(second);
        unsafe { std::mem::replace(&mut *generation.actions.get(), previous) }
    }

    fn acquire(&self) -> Reader<'_> {
        loop {
            let state = self.state.load(Ordering::SeqCst) & FLAGS;
            if let Some(reader) = self.reserve(state) {
                return reader;
            }
        }
    }

    #[inline]
    fn reserve(&self, state: usize) -> Option<Reader<'_>> {
        let state = state & FLAGS;
        if state & SEALED != 0 {
            return Some(Reader {
                generation: None,
                sealed: Some(
                    self.sealed
                        .get()
                        .expect("SEALED follows inline publication"),
                ),
                state: &self.state,
                reserved: false,
            });
        }
        if state & (FIRST | SECOND) == 0 {
            return Some(Reader {
                generation: None,
                sealed: None,
                state: &self.state,
                reserved: false,
            });
        }
        let generation = Some(self.generation(state & CURRENT != 0));
        self.state
            .try_update(Ordering::SeqCst, Ordering::SeqCst, |word| {
                word.checked_add(READER)
            })
            .ok()?;
        if self.state.load(Ordering::SeqCst) & FLAGS != state {
            self.state.fetch_sub(READER, Ordering::SeqCst);
            return None;
        }
        Some(Reader {
            generation,
            sealed: None,
            state: &self.state,
            reserved: true,
        })
    }

    pub(super) fn read(&self, index: usize) -> Option<PreviousAction> {
        if let Some(actions) = self.sealed.get() {
            return Some(PreviousAction::from(actions.get(index)?));
        }
        let reader = self.acquire();
        Some(PreviousAction::from(reader.actions().get(index)?))
    }
}

// SAFETY: serialized publishers mutate an inactive, unpublished or drained
// generation. Validated readers pin their generation until their slot drops.
// Sealing publishes a permanent inline snapshot and forbids future publication
// before redirecting acquisitions, then reclaims both temporary allocations
// after reserved readers drain.
// See `publish` and `acquire`; `sigaction` is plain Send + Sync C data.
unsafe impl Sync for PreviousActions {}

pub(super) struct Reader<'a> {
    generation: Option<&'a Generation>,
    sealed: Option<&'a Actions>,
    state: &'a AtomicUsize,
    reserved: bool,
}

impl Reader<'_> {
    pub(super) fn actions(&self) -> &[libc::sigaction] {
        self.array_actions()
            .map_or(&[], |actions| actions.as_slice())
    }

    fn array_actions(&self) -> Option<&Actions> {
        if let Some(sealed) = self.sealed {
            return Some(sealed);
        }
        let generation = self.generation?;
        // SAFETY: `acquire` reserved this generation before validating its
        // publication, in the same sequentially consistent order as the
        // publisher's drain check. Sealed readers use the separate immutable
        // inline snapshot above. Publication follows the complete write.
        // Reuse waits for reserved readers; the returned borrow ends before
        // Drop releases that slot. Drop holds no reference to the action bytes.
        let actions = unsafe { &*generation.actions.get() };
        actions.as_deref()
    }
}

impl Drop for Reader<'_> {
    fn drop(&mut self) {
        if self.reserved {
            self.state.fetch_sub(READER, Ordering::SeqCst);
        }
    }
}

/// Copy only what chaining needs. A custom or ignored action needs no signal
/// mask; the default path retains the complete original action for restoration.
/// This value owns its data, so no reader slot crosses a foreign callback.
pub(super) enum PreviousAction {
    Ignore,
    Default(libc::sigaction),
    Simple(usize),
    Siginfo(usize),
}

impl From<&libc::sigaction> for PreviousAction {
    fn from(action: &libc::sigaction) -> Self {
        if action.sa_sigaction == libc::SIG_IGN {
            Self::Ignore
        } else if action.sa_sigaction == libc::SIG_DFL {
            Self::Default(*action)
        } else {
            #[expect(
                unused_assignments,
                reason = "the dead initializer infers sa_flags' platform integer type"
            )]
            let mut siginfo = action.sa_flags;
            siginfo = libc::SA_SIGINFO as _;
            if action.sa_flags & siginfo == 0 {
                Self::Simple(action.sa_sigaction)
            } else {
                Self::Siginfo(action.sa_sigaction)
            }
        }
    }
}
