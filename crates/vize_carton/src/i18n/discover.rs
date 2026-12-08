//! Finding an opt-in locale catalog on disk for native hosts (the CLI).
//!
//! The catalog of `ja` is `@vizejs/locale-ja/messages.json`. A host looks in
//! this order and installs the first readable catalog:
//!
//! 1. `$VIZE_LOCALE_DIR/ja.json`, or `$VIZE_LOCALE_DIR/@vizejs/locale-ja/messages.json`
//!    (the variable may name a `node_modules` directory);
//! 2. `node_modules/@vizejs/locale-ja/messages.json` in each of the given
//!    roots (the project root, the working directory) and their ancestors;
//! 3. the same beside the running executable, whose npm install puts it in
//!    the `node_modules` tree that also holds `@vizejs/locale-ja`.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use super::{Locale, Translator, missing_catalog_warning, translator};

/// The environment variable naming a directory that holds locale catalogs.
pub const LOCALE_DIR_ENV: &str = "VIZE_LOCALE_DIR";

/// Where a locale's messages come from after [`ensure_catalog`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CatalogStatus {
    /// English: always built in.
    BuiltIn,
    /// The locale's catalog is installed.
    Installed,
    /// No catalog was found; messages fall back to English.
    Missing,
}

/// Make `locale`'s messages available, installing its catalog from disk when
/// needed. `roots` are searched, with their ancestors, for `node_modules`.
///
/// Never fails: an unreadable or absent catalog reports
/// [`CatalogStatus::Missing`] and lookups keep using English.
pub fn ensure_catalog(locale: Locale, roots: &[&Path]) -> CatalogStatus {
    ensure_in(translator(), locale, || {
        let locale_dir = std::env::var_os(LOCALE_DIR_ENV)
            .filter(|dir| !dir.is_empty())
            .map(PathBuf::from);
        let executable = std::env::current_exe().and_then(std::fs::canonicalize).ok();
        candidates(locale, locale_dir.as_deref(), roots, executable.as_deref())
    })
}

/// [`ensure_catalog`] against `translator`, reading `paths()` in order only
/// when `locale` still needs a catalog.
fn ensure_in(
    translator: &Translator,
    locale: Locale,
    paths: impl FnOnce() -> Vec<PathBuf>,
) -> CatalogStatus {
    if locale == Locale::En {
        return CatalogStatus::BuiltIn;
    }
    if !translator.has_catalog(locale) {
        for path in paths() {
            if std::fs::read_to_string(path).is_ok_and(|json| translator.install(locale, &json)) {
                break;
            }
        }
    }
    // A concurrent caller may have installed the catalog first.
    if translator.has_catalog(locale) {
        CatalogStatus::Installed
    } else {
        CatalogStatus::Missing
    }
}

/// The missing-catalog notice for `locale`, the first time it is asked for
/// in this process; `None` afterwards and for English.
pub fn take_missing_warning(locale: Locale) -> Option<String> {
    static WARNED: [AtomicBool; 2] = [AtomicBool::new(false), AtomicBool::new(false)];
    let [ja, zh] = &WARNED;
    let flag = match locale {
        Locale::En => return None,
        Locale::Ja => ja,
        Locale::Zh => zh,
    };
    if flag.swap(true, Ordering::Relaxed) {
        return None;
    }
    missing_catalog_warning(locale)
}

/// Every place `locale`'s catalog may be, in search order: the locale
/// directory, `node_modules` above each root, then around the executable.
fn candidates(
    locale: Locale,
    locale_dir: Option<&Path>,
    roots: &[&Path],
    executable: Option<&Path>,
) -> Vec<PathBuf> {
    let code = locale.code();
    let package = ["@vizejs/locale-", code].concat();
    let catalog = |modules: &Path| modules.join(&package).join("messages.json");
    let mut paths = Vec::new();
    if let Some(dir) = locale_dir {
        paths.push(dir.join([code, ".json"].concat()));
        paths.push(catalog(dir));
    }
    for root in roots {
        paths.extend(
            root.ancestors()
                .map(|dir| catalog(&dir.join("node_modules"))),
        );
    }
    for dir in executable.into_iter().flat_map(Path::ancestors).skip(1) {
        if dir.file_name().is_some_and(|name| name == "node_modules") {
            paths.push(catalog(dir));
        } else {
            paths.push(catalog(&dir.join("node_modules")));
        }
    }
    paths
}

#[cfg(test)]
mod tests;
