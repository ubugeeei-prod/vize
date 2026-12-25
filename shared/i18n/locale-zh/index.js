"use strict";

// Vize ships English only. This package carries the Chinese (Simplified)
// catalog: one flat `{ "key": "text" }` object in messages.json, generated from
// crates/vize_carton/src/i18n/zh.json. The vize CLI and @vizejs/native find
// it on their own; browser hosts import messages.json and pass it to
// `registerLocale("zh", text)` of @vizejs/wasm.

const path = require("node:path");

/** The locale this package carries. */
exports.locale = "zh";

/** Absolute path of the flat JSON catalog. */
exports.messagesPath = path.join(__dirname, "messages.json");
