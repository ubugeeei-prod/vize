use super::CrossFileAnalyzer;
use std::path::Path;
use vize_semantic::{Analyzer, Croquis};

impl CrossFileAnalyzer {
    pub(super) fn analyze_single_file(&self, source: &str, path: &Path) -> Croquis {
        let analyzer = Analyzer::with_options(self.single_file_options);
        let mut analyzer =
            if self.options.server_client_boundary && self.single_file_options.analyze_script {
                analyzer.with_binding_occurrences()
            } else {
                analyzer
            };

        // Detect if it's a Vue SFC
        let is_vue = path
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("vue"));

        if is_vue {
            // For Vue SFC, we need the script content extracted.
            // The caller should pass just the script content, or use
            // the WASM bindings which properly parse SFC.
            // For cross-file analysis, we treat Vue SFC source as script setup.
            analyzer.analyze_script_setup(source);
        } else if path
            .extension()
            .is_some_and(|extension| matches!(extension.to_str(), Some("jsx" | "tsx")))
        {
            analyzer.analyze_script_plain_jsx(source);
        } else {
            analyzer.analyze_script_plain(source);
        }

        analyzer.finish()
    }
}
