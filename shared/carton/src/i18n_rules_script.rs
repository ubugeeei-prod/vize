//! `<rule>.description` for script rules, `script/component-options-name-casing`
//! through `script/no-reserved-props`. Registered by
//! [`crate::i18n_rules_markup`], whose module docs state the contract.

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    (
        "script/component-options-name-casing.description",
        "Enforce PascalCase for registered component names",
    ),
    (
        "script/consistent-props-emits-key-quotes.description",
        "Require consistent quoted keys in props and emits declarations",
    ),
    (
        "script/consistent-type-imports.description",
        "Enforce consistent usage of type imports, counting template uses as value uses",
    ),
    (
        "script/custom-event-name-casing.description",
        "Enforce configured casing for emitted custom event names",
    ),
    (
        "script/define-emits-declaration.description",
        "Enforce the type-based defineEmits<{}>() form over the runtime/array form",
    ),
    (
        "script/define-macros-order.description",
        "Enforce a consistent order of the Vue compiler macros in <script setup>",
    ),
    (
        "script/define-props-declaration.description",
        "Enforce type-based defineProps<{ ... }>() over the runtime/object form",
    ),
    (
        "script/define-props-destructuring.description",
        "Enforce consistent style for defineProps destructuring in <script setup>",
    ),
    (
        "script/no-arrow-functions-in-watch.description",
        "Disallow arrow functions as Options API watch handlers",
    ),
    (
        "script/no-boolean-default.description",
        "Disallow a default on a Boolean prop",
    ),
    (
        "script/no-computed-properties-in-data.description",
        "Disallow using computed properties inside the component data function",
    ),
    (
        "script/no-deprecated-data-object-declaration.description",
        "Disallow an object literal as the component data option (Vue 3 requires a function)",
    ),
    (
        "script/no-deprecated-delete-set.description",
        "Disallow Vue 2 $set and $delete, which were removed in Vue 3",
    ),
    (
        "script/no-deprecated-destroyed-lifecycle.description",
        "Disallow deprecated destroyed and beforeDestroy lifecycle hooks",
    ),
    (
        "script/no-deprecated-dollar-listeners-api.description",
        "Disallow the $listeners instance property removed in Vue 3 (merged into $attrs)",
    ),
    (
        "script/no-deprecated-dollar-scopedslots-api.description",
        "Disallow the $scopedSlots instance property removed in Vue 3 (use $slots)",
    ),
    (
        "script/no-deprecated-events-api.description",
        "Disallow the removed Vue 2 events API ($on / $off / $once)",
    ),
    (
        "script/no-deprecated-model-definition.description",
        "Disallow the Vue 2 model option, which was removed in Vue 3",
    ),
    (
        "script/no-deprecated-props-default-this.description",
        "Disallow `this` inside a prop default/validator function (removed in Vue 3)",
    ),
    (
        "script/no-deprecated-vue-config-keycodes.description",
        "Disallow Vue.config.keyCodes, which was removed in Vue 3",
    ),
    (
        "script/no-dupe-keys.description",
        "Disallow duplicate keys across Options API props/data/computed/methods/setup/inject",
    ),
    (
        "script/no-duplicate-attr-inheritance.description",
        "Flag a component that applies its fallthrough attributes twice",
    ),
    (
        "script/no-export-in-script-setup.description",
        "Disallow export statements inside <script setup>",
    ),
    (
        "script/no-expose-after-await.description",
        "Disallow expose() and defineExpose() after an await",
    ),
    (
        "script/no-import-compiler-macros.description",
        "Disallow importing Vue compiler macros that are auto-imported",
    ),
    (
        "script/no-internal-imports.description",
        "Disallow importing from Vue internal modules",
    ),
    (
        "script/no-lifecycle-after-await.description",
        "Disallow lifecycle hooks and useTemplateRef() after an await in setup()",
    ),
    (
        "script/no-multiple-slot-args.description",
        "Disallow passing more than one argument to a scoped-slot function call",
    ),
    (
        "script/no-next-tick.description",
        "Disallow nextTick() usage in Vapor-oriented components",
    ),
    (
        "script/no-potential-component-option-typo.description",
        "Flag likely typos in Options API component option names",
    ),
    (
        "script/no-reactive-destructure.description",
        "Disallow destructuring reactive objects which loses reactivity",
    ),
    (
        "script/no-ref-as-operand.description",
        "Require ref-bound variables to be accessed via `.value` when used as an operand",
    ),
    (
        "script/no-required-prop-with-default.description",
        "Disallow a prop that is both required: true and has a default",
    ),
    (
        "script/no-reserved-identifiers.description",
        "Disallow using Vue compiler reserved identifiers",
    ),
    (
        "script/no-reserved-keys.description",
        "Disallow Vue-reserved names as Options API props/data/computed/methods/setup keys",
    ),
    (
        "script/no-reserved-props.description",
        "Disallow reserved names in a component's props declaration",
    ),
];
