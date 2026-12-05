//! Independent CPU accounting control with own threads and one waited child.
#![forbid(unsafe_code)]
use std::{hint::black_box, process::Command, thread};

fn work() {
    let mut value = 1_u64;
    for _ in 0..40_000_000 {
        value = black_box(value)
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1);
    }
    black_box(value);
}

fn main() {
    if std::env::args().nth(1).as_deref() == Some("--child") {
        work();
        return;
    }
    let thread = thread::spawn(work);
    work();
    thread.join().unwrap();
    let status = Command::new(std::env::current_exe().unwrap())
        .arg("--child")
        .status()
        .unwrap();
    assert!(status.success());
    println!("{{\"control\":true}}");
    std::process::exit(13);
}
