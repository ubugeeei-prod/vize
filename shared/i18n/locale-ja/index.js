"use strict";

// Vize ships English only. This package carries the Japanese catalog: one
// flat `{ "key": "text" }` object in messages.json, generated from
// shared/i18n/core/locales/ja.json. The vize CLI and @vizejs/native find
// it on their own; browser hosts import messages.json and pass it to
// `registerLocale("ja", text)` of @vizejs/wasm.

const path = require("node:path");

/** The locale this package carries. */
exports.locale = "ja";

/** Absolute path of the flat JSON catalog. */
exports.messagesPath = path.join(__dirname, "messages.json");
