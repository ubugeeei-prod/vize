use std::path::{Path, PathBuf};

use super::{CatalogStatus, candidates, ensure_in};
use crate::i18n::{Locale, Translator, translator};

/// A translator with the built-in English and no installed catalog.
fn english_only() -> Translator {
    Translator {
        english: translator().english.clone(),
        localized: Default::default(),
    }
}

fn package_catalog(modules: &str, code: &str) -> PathBuf {
    Path::new(modules)
        .join("@vizejs")
        .join(["locale-", code].concat())
        .join("messages.json")
}

#[test]
fn search_order_is_locale_dir_then_roots_then_executable() {
    let paths = candidates(
        Locale::Ja,
        Some(Path::new("/catalogs")),
        &[Path::new("/work/app")],
        Some(Path::new(
            "/opt/node_modules/@vizejs/cli-darwin-arm64/bin/vize",
        )),
    );
    let expected: Vec<PathBuf> = [
        PathBuf::from("/catalogs/ja.json"),
        package_catalog("/catalogs", "ja"),
        package_catalog("/work/app/node_modules", "ja"),
        package_catalog("/work/node_modules", "ja"),
        package_catalog("/node_modules", "ja"),
        package_catalog(
            "/opt/node_modules/@vizejs/cli-darwin-arm64/bin/node_modules",
            "ja",
        ),
        package_catalog(
            "/opt/node_modules/@vizejs/cli-darwin-arm64/node_modules",
            "ja",
        ),
        package_catalog("/opt/node_modules/@vizejs/node_modules", "ja"),
        package_catalog("/opt/node_modules", "ja"),
        package_catalog("/opt/node_modules", "ja"),
        package_catalog("/node_modules", "ja"),
    ]
    .into();
    assert_eq!(paths, expected);
    assert!(
        candidates(Locale::Zh, None, &[], None).is_empty(),
        "no locale dir, root or executable means nowhere to look"
    );
}

#[test]
fn installs_the_first_readable_catalog_and_reports_missing_otherwise() {
    let dir = tempfile::tempdir().unwrap();
    let catalog = dir
        .path()
        .join("node_modules/@vizejs/locale-ja/messages.json");
    std::fs::create_dir_all(catalog.parent().unwrap()).unwrap();
    std::fs::write(&catalog, r#"{ "test.hello": "こんにちは（パッケージ）" }"#).unwrap();
    let project = dir.path().join("packages/app");

    let translator = english_only();
    let roots = [project.as_path()];
    let paths = || candidates(Locale::Ja, None, &roots, None);
    assert_eq!(
        ensure_in(&translator, Locale::Ja, paths),
        CatalogStatus::Installed
    );
    assert_eq!(
        translator.get(Locale::Ja, "test.hello"),
        "こんにちは（パッケージ）"
    );
    // Keys the catalog lacks fall back to English, never to the key.
    assert_eq!(
        translator.get(Locale::Ja, "test.greeting"),
        translator.get(Locale::En, "test.greeting")
    );

    let paths = || candidates(Locale::Zh, None, &roots, None);
    assert_eq!(
        ensure_in(&translator, Locale::Zh, paths),
        CatalogStatus::Missing
    );
    assert_eq!(
        translator.get(Locale::Zh, "test.hello"),
        translator.get(Locale::En, "test.hello")
    );
    assert_eq!(
        ensure_in(&translator, Locale::En, Vec::new),
        CatalogStatus::BuiltIn
    );
}

#[test]
fn an_empty_or_unreadable_candidate_does_not_stop_the_search() {
    let dir = tempfile::tempdir().unwrap();
    let empty = dir.path().join("zh.json");
    std::fs::write(&empty, "{}").unwrap();
    let real = dir.path().join("real.json");
    std::fs::write(&real, r#"{ "test.hello": "你好" }"#).unwrap();
    let translator = english_only();
    let paths = || vec![dir.path().join("absent.json"), empty.clone(), real.clone()];
    assert_eq!(
        ensure_in(&translator, Locale::Zh, paths),
        CatalogStatus::Installed
    );
    assert_eq!(translator.get(Locale::Zh, "test.hello"), "你好");
}
