//! Opt-in locale catalogs for the commands that take `--locale`.
//!
//! Only English is built into the binary. Japanese and Chinese come from the
//! `@vizejs/locale-ja` / `@vizejs/locale-zh` packages, found on disk the way
//! [`vize_carton::i18n::ensure_catalog`] describes.

use std::path::Path;

use vize_carton::i18n::{CatalogStatus, Locale, ensure_catalog, take_missing_warning};

/// Make `locale`'s messages available for this run, looking for its catalog
/// package above each of `roots`. A missing package prints one warning and
/// the run continues in English.
pub(crate) fn prepare(locale: Locale, roots: &[&Path]) {
    if ensure_catalog(locale, roots) == CatalogStatus::Missing
        && let Some(warning) = take_missing_warning(locale)
    {
        eprintln!("[vize] {warning}");
    }
}
