//! Hand a producer's actual bytes to `tools/commands/fixtures/canon-goldens.ts`.

use std::path::PathBuf;

/// With `VIZE_GOLDEN_CAPTURE=DIR` set, write `text` to `DIR/name`. The caller
/// still compares it with its golden: a capture is never an oracle.
pub fn capture_golden(name: &str, text: &str) {
    let Some(directory) = std::env::var_os("VIZE_GOLDEN_CAPTURE").map(PathBuf::from) else {
        return;
    };
    std::fs::create_dir_all(&directory).expect("golden capture directory");
    std::fs::write(directory.join(name), text).expect("golden capture");
}
