//! Platform-valid file URLs for the unchanged original Router path vectors.

use tower_lsp::lsp_types::Url;

pub(super) fn file_uri(original: &str) -> Url {
    #[cfg(windows)]
    let native =
        vize_shared_lib::cstr!("file:///C:/{}", original.strip_prefix("file:///").unwrap());
    #[cfg(windows)]
    let original = native.as_str();
    Url::parse(original).unwrap()
}
