//! Catalog of cross-file diagnostic codes, part 2.
//! See [`crate::i18n_croquis`].

/// `(key, en)`.
pub(crate) static ENTRIES: &[(&str, &str)] = &[
    (
        "vize:croquis/cf/provide-inject-type.message",
        "A provided value and its inject do not have the same type.",
    ),
    (
        "vize:croquis/cf/provide-inject-type.help",
        "Provide a value of the type the inject declares.",
    ),
    (
        "vize:croquis/cf/provide-without-symbol.message",
        "`provide` uses a plain key instead of an `InjectionKey` symbol.",
    ),
    (
        "vize:croquis/cf/provide-without-symbol.help",
        "Provide and inject with the same `InjectionKey` symbol.",
    ),
    (
        "vize:croquis/cf/inject-without-symbol.message",
        "`inject` uses a plain key instead of an `InjectionKey` symbol.",
    ),
    (
        "vize:croquis/cf/inject-without-symbol.help",
        "Inject the `InjectionKey` symbol the provider uses.",
    ),
    (
        "vize:croquis/cf/non-reactive-provide.message",
        "A provided value is not reactive, so descendants will not see updates.",
    ),
    (
        "vize:croquis/cf/non-reactive-provide.help",
        "Provide a `ref`, `reactive` object, or `computed`.",
    ),
    (
        "vize:croquis/cf/duplicate-id.message",
        "The same element id is used in more than one component.",
    ),
    (
        "vize:croquis/cf/duplicate-id.help",
        "Give each element a distinct id.",
    ),
    (
        "vize:croquis/cf/non-unique-id.message",
        "An element id inside a loop is not unique per item.",
    ),
    (
        "vize:croquis/cf/non-unique-id.help",
        "Include the item key in the id.",
    ),
    (
        "vize:croquis/cf/browser-api-ssr.message",
        "A browser-only API is used where the component can render on the server.",
    ),
    (
        "vize:croquis/cf/browser-api-ssr.help",
        "Guard the call with `import.meta.client` or move it into `onMounted`.",
    ),
    (
        "vize:croquis/cf/async-no-suspense.message",
        "An async component is rendered without a Suspense boundary.",
    ),
    (
        "vize:croquis/cf/async-no-suspense.help",
        "Wrap the async component in `<Suspense>`.",
    ),
    (
        "vize:croquis/cf/hydration-risk.message",
        "The render can disagree between the server and the client.",
    ),
    (
        "vize:croquis/cf/hydration-risk.help",
        "Keep the first client render equal to the server HTML.",
    ),
    (
        "vize:croquis/cf/uncaught-error.message",
        "A component can throw and no error boundary catches it.",
    ),
    (
        "vize:croquis/cf/uncaught-error.help",
        "Wrap it in an error boundary with an error slot or `onErrorCaptured`.",
    ),
    (
        "vize:croquis/cf/missing-suspense.message",
        "An async dependency is used outside a Suspense boundary.",
    ),
    (
        "vize:croquis/cf/missing-suspense.help",
        "Add a `<Suspense>` ancestor.",
    ),
    (
        "vize:croquis/cf/suspense-no-fallback.message",
        "`<Suspense>` has no fallback content.",
    ),
    (
        "vize:croquis/cf/suspense-no-fallback.help",
        "Add a `#fallback` slot.",
    ),
    (
        "vize:croquis/cf/circular-dep.message",
        "Components import each other in a cycle.",
    ),
    (
        "vize:croquis/cf/circular-dep.help",
        "Break the cycle by moving the shared piece into a third module.",
    ),
    (
        "vize:croquis/cf/deep-import.message",
        "An import chain is deeper than the project allows.",
    ),
    (
        "vize:croquis/cf/deep-import.help",
        "Import from a closer module, or re-export a public entry.",
    ),
    (
        "vize:croquis/cf/unregistered-component.message",
        "A template uses a component that is not registered or imported.",
    ),
    (
        "vize:croquis/cf/unregistered-component.help",
        "Import the component or register it.",
    ),
    (
        "vize:croquis/cf/unresolved-import.message",
        "An import does not resolve to a module.",
    ),
    (
        "vize:croquis/cf/unresolved-import.help",
        "Fix the specifier so it points at a file that exists.",
    ),
    (
        "vize:croquis/cf/undeclared-prop.message",
        "A parent passes a prop the child does not declare.",
    ),
    (
        "vize:croquis/cf/undeclared-prop.help",
        "Declare the prop, or stop passing it.",
    ),
    (
        "vize:croquis/cf/missing-required-prop.message",
        "A required prop is not passed.",
    ),
    (
        "vize:croquis/cf/missing-required-prop.help",
        "Pass the prop, or stop marking it required.",
    ),
    (
        "vize:croquis/cf/prop-type-mismatch.message",
        "A passed prop value does not match the declared type.",
    ),
    (
        "vize:croquis/cf/prop-type-mismatch.help",
        "Pass a value of the declared type.",
    ),
    (
        "vize:croquis/cf/undefined-slot.message",
        "A parent fills a slot the child does not expose.",
    ),
    (
        "vize:croquis/cf/undefined-slot.help",
        "Use a slot the child declares, or add that slot to the child.",
    ),
];
