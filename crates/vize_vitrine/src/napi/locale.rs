//! Opt-in locale catalogs for the Node.js bindings.
//!
//! Only English is built in. `@vizejs/native`'s JavaScript layer reads the
//! `messages.json` of `@vizejs/locale-ja` / `@vizejs/locale-zh` and hands it
//! to [`register_locale`] before the first call that asks for that locale.
// `#[napi]` generates the argument conversion next to each function, so the
// expectation covers the module rather than the item.
#![expect(
    clippy::disallowed_types,
    reason = "N-API passes JavaScript strings as std `String`s"
)]

use napi_derive::napi;
use vize_carton::i18n::{Locale, has_catalog, install_catalog};

/// Install a locale's flat JSON catalog (`@vizejs/locale-<code>/messages.json`)
/// for the rest of the process. Returns `true` when this call installed it;
/// `false` for English (built in), an unknown code, an already registered
/// locale or a catalog without messages.
#[napi(js_name = "registerLocale")]
pub fn register_locale(code: String, messages_json: String) -> bool {
    Locale::parse(&code).is_some_and(|locale| install_catalog(locale, &messages_json))
}

/// Whether `code`'s messages are available: always for English, for `ja` and
/// `zh` once registered, never for an unknown code.
#[napi(js_name = "isLocaleRegistered")]
pub fn is_locale_registered(code: String) -> bool {
    Locale::parse(&code).is_some_and(has_catalog)
}
