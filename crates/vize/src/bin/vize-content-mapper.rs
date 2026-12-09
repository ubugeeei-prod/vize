//! Content mapper without the unrelated CLI command graph.

vize::native_cli_allocator!();

fn main() {
    configure_cli_allocator();
    vize::cli::run_content_mapper_from_env();
}
