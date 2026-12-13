//! `<rule>.description` for the ecosystem (Nuxt, Vue Router, Pinia, vue-i18n,
//! Void, Vue Test Utils, Tailwind CSS) and Nuxt config rules. Registered by
//! [`crate::i18n_rules_markup`], whose module docs state the contract.

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    (
        "ecosystem/nuxt-prefer-nuxt-link.description",
        "Prefer NuxtLink for internal application links",
    ),
    (
        "ecosystem/pinia-prefer-store-to-refs.description",
        "Prefer storeToRefs() when destructuring Pinia stores",
    ),
    (
        "ecosystem/router-link-require-to.description",
        "Require a `to` target on RouterLink and NuxtLink components",
    ),
    (
        "ecosystem/tailwind-enforce-canonical-classes.description",
        "Enforce Tailwind CSS's canonical spelling of classes",
    ),
    (
        "ecosystem/tailwind-enforce-consistent-class-order.description",
        "Enforce Tailwind CSS's own order of classes",
    ),
    (
        "ecosystem/tailwind-enforce-consistent-line-wrapping.description",
        "Enforce consistent line wrapping of long Tailwind CSS class lists",
    ),
    (
        "ecosystem/tailwind-no-deprecated-classes.description",
        "Disallow Tailwind CSS class names that Tailwind v4 replaced",
    ),
    (
        "ecosystem/tailwind-no-conflicting-classes.description",
        "Disallow Tailwind CSS classes that override each other in one class list",
    ),
    (
        "ecosystem/tailwind-no-duplicate-classes.description",
        "Disallow duplicate classes in Tailwind CSS class lists",
    ),
    (
        "ecosystem/tailwind-no-unnecessary-whitespace.description",
        "Disallow unnecessary whitespace in Tailwind CSS class lists",
    ),
    (
        "ecosystem/tailwind-no-restricted-classes.description",
        "Disallow project-restricted class names and patterns in templates and module helpers",
    ),
    (
        "ecosystem/tailwind-no-unknown-classes.description",
        "Disallow classes that Tailwind CSS does not generate",
    ),
    (
        "ecosystem/void-link-require-href.description",
        "Require `href` on Void Vue Link components",
    ),
    (
        "ecosystem/void-link-valid-method.description",
        "Validate static Void Vue Link method props",
    ),
    (
        "ecosystem/vue-i18n-no-missing-key.description",
        "Report static vue-i18n keys that are absent from local SFC messages",
    ),
    (
        "ecosystem/vue-router-prefer-named-link.description",
        "Prefer named route objects over static path strings in RouterLink",
    ),
    (
        "ecosystem/vue-router-prefer-named-push.description",
        "Prefer named route objects for Vue Router programmatic navigation",
    ),
    (
        "ecosystem/vue-test-utils-no-html-snapshot.description",
        "Avoid snapshotting wrapper.html() in Vue Test Utils tests",
    ),
    (
        "nuxt/no-nuxt-config-test-key.description",
        "Disallow setting `test` key in Nuxt config",
    ),
    (
        "nuxt/no-page-meta-runtime-values.description",
        "Disallow runtime context values inside `definePageMeta` at the eager level, which is extracted into a separate chunk at build time and runs before component setup",
    ),
    (
        "nuxt/nuxt-config-keys-order.description",
        "Prefer recommended order of Nuxt config properties",
    ),
    (
        "nuxt/prefer-import-meta.description",
        "Prefer using `import.meta.*` over `process.*`",
    ),
];
