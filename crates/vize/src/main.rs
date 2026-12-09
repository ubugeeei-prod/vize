//! Native CLI binary for Vize.

vize::native_cli_allocator!();

fn main() {
    configure_cli_allocator();
    vize::cli::run_from_env();
}
