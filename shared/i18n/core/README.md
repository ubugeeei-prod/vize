# vize_i18n

Support and deprecation guarantees are defined in the
[Rust crate support tiers](https://github.com/ubugeeei-prod/vize/blob/main/docs/content/stability.md#rust-crate-support-tiers).

`vize_i18n` holds the message catalogs of the Vize tools and looks messages up
in the reader's language. It used to be part of `vize_carton`.

## Highlights

- English is built in; any key a catalog lacks falls back to English
- Japanese and Chinese catalogs install once per process from
  `@vizejs/locale-ja` and `@vizejs/locale-zh`
- The `embedded-locales` feature embeds every catalog instead (tests use it)

## Common Exports

- `Locale`, `Translator`
- `install_catalog`, `has_catalog`, `ensure_catalog`

## License

MIT
