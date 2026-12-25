//! Plain spellings of Windows verbatim paths handed to host file watchers.

use std::path::PathBuf;
use vize_shared_lib::String;

/// `\\?\C:\x` → `C:\x` and `\\?\UNC\host\share\x` → `\\host\share\x` (also the
/// `//?/` spelling tools print) on Windows, only when the plain spelling names
/// the same file, as `dunce::simplified` decides. `None` leaves `path` as is.
#[cfg(windows)]
pub fn plain_windows_path(path: &str) -> Option<String> {
    vize_compiler_sfc::vite_plugin::windows_path::strip_verbatim_prefix(path)
}

/// No other host has verbatim paths.
#[cfg(not(windows))]
pub fn plain_windows_path(_path: &str) -> Option<String> {
    None
}

/// [`plain_windows_path`] for an owned path.
pub fn plain_windows_path_buf(path: PathBuf) -> PathBuf {
    path.to_str()
        .and_then(plain_windows_path)
        .map_or(path, |plain| PathBuf::from(plain.as_str()))
}
