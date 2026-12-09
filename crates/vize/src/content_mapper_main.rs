//! Content mapper without the unrelated CLI command graph.

mod process_allocator;

fn main() {
    process_allocator::configure();
    vize::run_content_mapper_from_env();
}
