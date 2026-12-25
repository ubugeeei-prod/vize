use super::{CrossFileAnalyzer, CrossFileOptions};
use insta::assert_snapshot;
use std::path::Path;
use vize_carton::append;
use vize_semantic::AnalyzerOptions;

mod fallthrough;
mod full;
mod graph;
mod provide_inject;
mod reactivity;
