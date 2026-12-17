// DO NOT EDIT. Generated from crates/vize_patina/src/plugin_batch/records.rs.
// Run `VIZE_UPDATE_PLUGIN_RECORDS=1 cargo test -p vize_patina plugin_batch::records` to update it.

/** Visitor keys: each namespace maps a camelCase key to its record kind. */
export const RECORD_KEYS = Object.freeze({
  ui: Object.freeze({
    element: "ui.element",
    component: "ui.component",
    text: "ui.text",
    interpolation: "ui.interpolation",
    comment: "ui.comment",
    if: "ui.if",
    for: "ui.for",
    slot: "ui.slot",
    bind: "ui.bind",
    on: "ui.on",
    model: "ui.model",
    slotContent: "ui.slot-content",
  }),
  vue: Object.freeze({
    directive: "vue.directive",
    cssBind: "vue.css-bind",
    sync: "vue.sync",
    slotScope: "vue.slot-scope",
    once: "vue.once",
    memo: "vue.memo",
    show: "vue.show",
    html: "vue.html",
    text: "vue.text",
    cloak: "vue.cloak",
  }),
  script: Object.freeze({
    call: "script.call",
  }),
  sfc: Object.freeze({
    customBlock: "sfc.custom-block",
  }),
});
