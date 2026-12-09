//! Content mapper without the unrelated CLI command graph.

#[path = "../process_allocator.rs"]
mod process_allocator;

fn main() {
    process_allocator::configure();
    vize::cli::run_content_mapper_from_env();
}
