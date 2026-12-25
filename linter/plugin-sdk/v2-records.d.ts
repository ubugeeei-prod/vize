// DO NOT EDIT. Generated from crates/vize_patina/src/plugin_batch/records.rs.
// Run `VIZE_UPDATE_PLUGIN_RECORDS=1 cargo test -p vize_patina plugin_batch::records` to update it.

/** One static attribute as authored: its name and its value, `null` when it has none. */
export type StaticAttribute = readonly [name: string, value: string | null];

/** The authored text of a `v-for`'s alias positions. */
export interface ForAlias {
  /** The item alias. */
  readonly value: string;
  /** The second alias (Vue's key position), `null` when absent. */
  readonly key: string | null;
  /** The third alias (the index position), `null` when absent. */
  readonly index: string | null;
}

/** One mustache of an interpolation run. A report or fix on it covers its trimmed expression. */
export interface InterpolationExpressionPart {
  readonly dynamic: true;
  /** The trimmed expression between the braces. */
  readonly value: string;
}

/** Static text between the mustaches of an interpolation run. A report or fix on it covers the authored text. */
export interface InterpolationTextPart {
  readonly dynamic: false;
  /** The text as Vue renders it: entities decoded, whitespace condensed. */
  readonly value: string;
}

/** One part of an interpolation run, in document order. */
export type InterpolationPart = InterpolationExpressionPart | InterpolationTextPart;

/** Kind-specific fields of every public record. */
export interface RecordFields {
  /** A native element. */
  readonly "ui.element": {
    /** The tag name as authored. */
    readonly name: string;
    /** Static attributes in authored order. */
    readonly attrs: readonly StaticAttribute[];
  };
  /** A component element. */
  readonly "ui.component": {
    /** The component name as authored. */
    readonly name: string;
    /** Static attributes in authored order. */
    readonly attrs: readonly StaticAttribute[];
  };
  /** Text that renders on its own. */
  readonly "ui.text": {
    /** The text content. */
    readonly value: string;
  };
  /** A run of mustaches, possibly with static text between them. */
  readonly "ui.interpolation": {
    /** A single mustache's expression, or the normalized source of the whole run. */
    readonly value: string;
    /** Every mustache and static text of the run, in document order. */
    readonly parts: readonly InterpolationPart[];
  };
  /** An HTML comment. */
  readonly "ui.comment": {
    /** The comment content. */
    readonly value: string;
  };
  /** A `v-if` / `v-else-if` / `v-else` chain. */
  readonly "ui.if": {};
  /** A `v-for` loop. */
  readonly "ui.for": {
    /** The iterated source expression. */
    readonly value: string;
    /** The alias positions. */
    readonly alias: ForAlias;
  };
  /** A `<slot>` outlet. */
  readonly "ui.slot": {
    /** The static slot name; absent when the name is dynamic. */
    readonly name?: string;
    /** Static attributes in authored order. */
    readonly attrs: readonly StaticAttribute[];
  };
  /** A `v-bind` / `:prop` binding. */
  readonly "ui.bind": {
    /** The static argument; absent for a dynamic argument or an object spread. */
    readonly name?: string;
    /** The bound expression (a same-name shorthand expands); absent for a valueless dynamic argument. */
    readonly value?: string;
  };
  /** A `v-on` / `@event` listener. */
  readonly "ui.on": {
    /** The static event name; absent for a dynamic name or an object spread. */
    readonly name?: string;
    /** The handler expression; absent without a handler. */
    readonly value?: string;
  };
  /** A `v-model` binding. */
  readonly "ui.model": {
    /** The static argument; absent for the default model. */
    readonly name?: string;
    /** The model expression. */
    readonly value: string;
  };
  /** A `v-slot` / `#slot` slot content declaration. */
  readonly "ui.slot-content": {
    /** The static slot name; absent when it is dynamic or implicit (bare `v-slot`). */
    readonly name?: string;
    /** The slot props pattern; absent without one. */
    readonly value?: string;
  };
  /** A custom directive. */
  readonly "vue.directive": {
    /** The directive name without `v-`. */
    readonly name: string;
    /** The directive expression; absent without one. */
    readonly value?: string;
  };
  /** A `v-bind()` of a `<style>` block. */
  readonly "vue.css-bind": {};
  /** A Vue 2 `.sync` binding. */
  readonly "vue.sync": {};
  /** A Vue 2 `slot-scope` attribute. */
  readonly "vue.slot-scope": {};
  /** A `v-once` directive. */
  readonly "vue.once": {};
  /** A `v-memo` directive. */
  readonly "vue.memo": {};
  /** A `v-show` directive. */
  readonly "vue.show": {};
  /** A `v-html` directive. */
  readonly "vue.html": {};
  /** A `v-text` directive. */
  readonly "vue.text": {};
  /** A `v-cloak` directive. */
  readonly "vue.cloak": {};
  /** A call expression in an inline script or script setup block. */
  readonly "script.call": {
    /** The callee as authored. */
    readonly name: string;
    /** The full call as authored. */
    readonly value: string;
    /** The decoded first argument when it is a string literal. */
    readonly firstStringArgument?: string;
  };
  /** A custom block in the SFC, without resolving external sources. */
  readonly "sfc.custom-block": {
    /** The block tag name. */
    readonly name: string;
    /** The inline block content as authored. */
    readonly value: string;
    /** Block attributes in name order. */
    readonly attributes: readonly (readonly [name: string, value: string])[];
  };
}

/** Visitor keys: each namespace maps a camelCase key to its record kind. */
export interface RecordKeys {
  readonly ui: {
    readonly element: "ui.element";
    readonly component: "ui.component";
    readonly text: "ui.text";
    readonly interpolation: "ui.interpolation";
    readonly comment: "ui.comment";
    readonly if: "ui.if";
    readonly for: "ui.for";
    readonly slot: "ui.slot";
    readonly bind: "ui.bind";
    readonly on: "ui.on";
    readonly model: "ui.model";
    readonly slotContent: "ui.slot-content";
  };
  readonly vue: {
    readonly directive: "vue.directive";
    readonly cssBind: "vue.css-bind";
    readonly sync: "vue.sync";
    readonly slotScope: "vue.slot-scope";
    readonly once: "vue.once";
    readonly memo: "vue.memo";
    readonly show: "vue.show";
    readonly html: "vue.html";
    readonly text: "vue.text";
    readonly cloak: "vue.cloak";
  };
  readonly script: {
    readonly call: "script.call";
  };
  readonly sfc: {
    readonly customBlock: "sfc.custom-block";
  };
}
