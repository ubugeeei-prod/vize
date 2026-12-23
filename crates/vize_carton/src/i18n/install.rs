//! Installing an opt-in locale catalog into a translator at runtime.
//!
//! Japanese and Chinese ship as the `@vizejs/locale-ja` and
//! `@vizejs/locale-zh` packages: one flat JSON object of `key → text` each.
//! A host reads one and installs it once; the catalog then lives for the
//! process. English never needs installing.

use super::{Locale, MessageMap, Translator, load_json, translator};

impl Translator {
    /// Install `json`, a flat `{ "key": "text", ... }` catalog, as the
    /// messages of `locale`.
    ///
    /// Returns `true` when this call installed it. Returns `false` for
    /// English (always built in), when `locale` already has a catalog (the
    /// first one stays), or when `json` holds no messages.
    pub fn install(&self, locale: Locale, json: &str) -> bool {
        let Some(slot) = self.catalog_slot(locale) else {
            return false;
        };
        if slot.get().is_some() {
            return false;
        }
        // Copy message by message, so a rejected `json` leaves nothing behind.
        let mut messages = MessageMap::default();
        load_json(&mut messages, json, |text| Box::leak(Box::from(text)));
        !messages.is_empty() && slot.set(messages).is_ok()
    }

    /// Whether `locale`'s messages are available: always for English,
    /// otherwise once its catalog is installed.
    #[inline]
    pub fn has_catalog(&self, locale: Locale) -> bool {
        self.catalog_slot(locale)
            .is_none_or(|slot| slot.get().is_some())
    }
}

/// Install `locale`'s catalog into the global translator for the rest of the
/// process. See [`Translator::install`].
pub fn install_catalog(locale: Locale, json: &str) -> bool {
    translator().install(locale, json)
}

/// Whether the global translator has `locale`'s messages.
#[inline]
pub fn has_catalog(locale: Locale) -> bool {
    translator().has_catalog(locale)
}

/// The one-line notice a host prints when `locale` was requested but its
/// catalog package is not installed, or `None` for English.
pub fn missing_catalog_warning(locale: Locale) -> Option<String> {
    let package = locale.catalog_package()?;
    Some(
        [
            "Locale \"",
            locale.code(),
            "\" needs ",
            package,
            "; install it to see ",
            locale.english_name(),
            " messages. Using English.",
        ]
        .concat(),
    )
}
