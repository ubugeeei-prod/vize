#!/usr/bin/env bash
# DO NOT EDIT. Generated from .x/config/pkl/scripts/.github/actions/test-native-navigation/scripts/test-retained-native-navigation-owners-and-responses.sh.pkl.
# Edit the Pkl source and run `node .x/commands/generate/repository-config.ts`.
cargo test --locked -p vize_language_server --test file_rename_declarations -- --nocapture
cargo test --locked -p vize_language_server --features experimental-source-navigation --test file_rename_declarations -- --nocapture
cargo test --locked -p vize_language_server --lib server::state::project_contexts::lock_order_tests::linked_admission:: -- --nocapture
cargo test --locked -p vize_language_server --features experimental-source-navigation --lib server::state::project_contexts::lock_order_tests::linked_admission:: -- --nocapture
cargo test --locked -p vize_language_server --lib source_project::navigation::linked_tests:: -- --nocapture
cargo test --locked -p vize_language_server --lib server::linked_editing:: -- --nocapture
cargo test --locked -p vize_language_server --lib server::state::native_names:: -- --nocapture
cargo test --locked -p vize_language_server --no-default-features --features retained-program --lib server::linked_editing:: -- --nocapture
cargo test --locked -p vize_language_server --no-default-features --features retained-program --lib source_project::navigation::linked_tests:: -- --nocapture
cargo test --locked -p vize_language_server --features experimental-source-navigation --lib server::linked_editing:: -- --nocapture
cargo clippy --locked -p vize_language_server --all-targets -- -D warnings
cargo clippy --locked -p vize_language_server --no-default-features --features retained-program --all-targets -- -D warnings
cargo test --locked -p vize_language_server --features experimental-source-navigation --lib source_project:: -- --nocapture
cargo test --locked -p vize_language_server --features experimental-source-navigation --lib server::native_navigation:: -- --nocapture
cargo test --locked -p vize_language_server --features experimental-source-navigation --lib server::project_contexts:: -- --nocapture
cargo test --locked -p vize_language_server --features experimental-source-navigation --lib module_link -- --nocapture
cargo test --locked -p vize_language_server --no-default-features --features experimental-source-navigation --lib module_link -- --nocapture
cargo check --locked -p vize_language_server --no-default-features --features experimental-source-navigation
cargo clippy --locked -p vize_language_server --features experimental-source-navigation --all-targets -- -D warnings
