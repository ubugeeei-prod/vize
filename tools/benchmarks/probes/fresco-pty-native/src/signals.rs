//! Foreign callbacks and actual native mask/termios oracles.
use std::{
    mem::MaybeUninit,
    ptr,
    sync::atomic::{AtomicI32, AtomicUsize, Ordering},
};

pub(super) const ENTRY_ERRNO: i32 = libc::E2BIG;
pub(super) static SIMPLE: AtomicUsize = AtomicUsize::new(0);
pub(super) static SIGINFO: AtomicUsize = AtomicUsize::new(0);
pub(super) static OBSERVED_SIGNAL: AtomicI32 = AtomicI32::new(0);
pub(super) static OBSERVED_ERRNO: AtomicI32 = AtomicI32::new(0);
pub(super) static INFORMATION: AtomicUsize = AtomicUsize::new(0);
pub(super) static ENTRY_MASK: AtomicUsize = AtomicUsize::new(0);
pub(super) static CALLBACK_ERRORS: AtomicUsize = AtomicUsize::new(0);

// sigprocmask and sigismember are POSIX async-signal-safe queries; see
// https://man7.org/linux/man-pages/man7/signal-safety.7.html . No timer or
// allocator runs in a callback, and errno is captured before the queries.
pub(super) fn blocked_usr1() -> i32 {
    let mut blocked = MaybeUninit::<libc::sigset_t>::zeroed();
    // SAFETY: null input only queries the current mask into live local storage.
    let status = unsafe { libc::sigprocmask(libc::SIG_BLOCK, ptr::null(), blocked.as_mut_ptr()) };
    if status == 0 {
        // SAFETY: the successful query initialized the signal set.
        unsafe { libc::sigismember(blocked.as_ptr(), libc::SIGUSR1) }
    } else {
        -1
    }
}
fn observe_entry(signal: i32) {
    OBSERVED_SIGNAL.store(signal, Ordering::Relaxed);
    OBSERVED_ERRNO.store(errno::errno().0, Ordering::Relaxed);
    let inherited = blocked_usr1();
    ENTRY_MASK.store(usize::from(inherited == 1), Ordering::Relaxed);
    if inherited != 1 {
        CALLBACK_ERRORS.fetch_add(1, Ordering::Relaxed);
    }
}
pub(super) extern "C" fn simple(signal: i32) {
    SIMPLE.fetch_add(1, Ordering::Relaxed);
    observe_entry(signal);
    errno::set_errno(errno::Errno(libc::EDOM));
}
pub(super) extern "C" fn siginfo(signal: i32, info: *mut libc::siginfo_t, _: *mut libc::c_void) {
    SIGINFO.fetch_add(1, Ordering::Relaxed);
    observe_entry(signal);
    INFORMATION.store(0, Ordering::Relaxed);
    if !info.is_null() {
        // SAFETY: the synchronous kernel SA_SIGINFO delivery supplies this value.
        let supplied_signal = unsafe { (*info).si_signo };
        INFORMATION.store(usize::from(supplied_signal == signal), Ordering::Relaxed);
    }
    errno::set_errno(errno::Errno(libc::ERANGE));
}
pub(super) fn action(signal: i32, handler: usize, flags: i32) {
    // SAFETY: zero is a valid Linux sigaction base; fields are set before use.
    let mut action = unsafe { MaybeUninit::<libc::sigaction>::zeroed().assume_init() };
    action.sa_sigaction = handler;
    action.sa_flags = flags;
    // SAFETY: the initialized local mask and action are borrowed for each call.
    unsafe {
        assert_eq!(libc::sigemptyset(&mut action.sa_mask), 0);
        assert_eq!(libc::sigaddset(&mut action.sa_mask, libc::SIGUSR1), 0);
        assert_eq!(libc::sigaction(signal, &action, ptr::null_mut()), 0);
    }
}
pub(super) fn mask(signal: i32, flags: i32) {
    let mut saved = MaybeUninit::<libc::sigaction>::zeroed();
    // SAFETY: query-only sigaction initializes the local output on success.
    assert_eq!(
        unsafe { libc::sigaction(signal, ptr::null(), saved.as_mut_ptr()) },
        0
    );
    // SAFETY: successful sigaction initialized the output.
    let saved = unsafe { saved.assume_init() };
    assert_eq!(saved.sa_flags & flags, flags);
    assert_ne!(saved.sa_flags & libc::SA_SIGINFO, 0);
    // SAFETY: sigaction initialized this signal set.
    assert_eq!(
        unsafe { libc::sigismember(&saved.sa_mask, libc::SIGUSR1) },
        1
    );
}
pub(super) fn attributes() -> libc::termios {
    let mut value = MaybeUninit::<libc::termios>::zeroed();
    // SAFETY: stdin is the parent's real PTY slave and output is writable.
    assert_eq!(
        unsafe { libc::tcgetattr(libc::STDIN_FILENO, value.as_mut_ptr()) },
        0
    );
    // SAFETY: successful tcgetattr initialized the complete value.
    unsafe { value.assume_init() }
}
pub(super) fn assert_attributes(expected: &libc::termios) {
    let actual = attributes();
    assert_eq!(actual.c_iflag, expected.c_iflag);
    assert_eq!(actual.c_oflag, expected.c_oflag);
    assert_eq!(actual.c_cflag, expected.c_cflag);
    assert_eq!(
        actual.c_lflag & !libc::PENDIN,
        expected.c_lflag & !libc::PENDIN
    );
    assert_eq!(actual.c_cc, expected.c_cc);
    // SAFETY: both termios values are initialized query results.
    assert_eq!(unsafe { libc::cfgetispeed(&actual) }, unsafe {
        libc::cfgetispeed(expected)
    });
    assert_eq!(unsafe { libc::cfgetospeed(&actual) }, unsafe {
        libc::cfgetospeed(expected)
    });
}
