//! Native CLI binary for Vize.

mod process_allocator;

fn main() {
    process_allocator::configure();
    vize::cli::run_from_env();
}
