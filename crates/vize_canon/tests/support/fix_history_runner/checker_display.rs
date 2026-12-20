//! Version-specific type elision in the original fix-history vectors.
//! Observed in run 50623173652, job 156205265635. Nothing is removed
//! from actual diagnostics or rewritten in the historical fixtures.
use super::Diagnostic;
use std::{path::Path, process::Command};
use vize_canon::batch::CorsaExecutor;

type Elision = (&'static str, &'static str, usize);

fn elisions(pack: &str, case: &str) -> &'static [Elision] {
    match (pack, case) {
        ("content-mapper-musea-art-10186", "bound-component-props")
        | (
            "check-unknown-props-config-4918",
            "inherited-check-unknown-props-reports-unknown-extras",
        )
        | (
            "check-unknown-props-config-4918",
            "strict-templates-keeps-native-root-fallthrough-open",
        )
        | ("generic-component-global-attrs", "closed-generic-unknown-attrs-rejected")
        | ("tsx-sfc-component-props-5962", "tsx-union-component-wrong-alpha-type") => {
            &[(" & { ...; }", " & ...", 2)]
        }
        ("required-default-props", "required-props-without-default-stay-required") => {
            &[(" & { ...; }", " & ...", 6)]
        }
        ("strict-html-fallthrough-literal-dedup-4992", "unknown-attr-stays-strict-invalid")
        | ("misskey-generated-inference-9516", "authored-unknown-prop-control") => {
            &[(" & { ...; }", " & ...", 1)]
        }
        ("art-variant-implicit-component-9854", "implicit-and-explicit-props") => {
            &[(" & { ...; }", " & ...", 4)]
        }
        ("setup-custom-properties", "options-api-slot-loop-unknown-name") => {
            &[("..., {}>", "..., ...>", 2)]
        }
        ("nuxt2-setup-spread-instance-global-3698", "vue-typed-no-spread-dollar-fetch")
        | (
            "options-api-method-body-anchors-3596",
            "options-method-missing-member-below-long-template",
        )
        | ("options-unknown-template-instance-3903", "options-unknown-name-on-instance")
        | ("options-unknown-template-instance-3903", "script-declared-namespace-unknown-name")
        | ("options-setup-spread-bindings-2005", "setup-spread-binding-misspelled") => {
            &[("..., {}>", "..., ...>", 1)]
        }
        ("options-template-literal-bindings-3086", "setup-spread-template-literals")
        | ("options-template-literal-bindings-3086", "setup-spread-literal-member-error") => {
            &[("..., {}>", "..., ...>", 3)]
        }
        ("ast-prop-interface-fields-1394", "comment-decoy-field-is-not-a-prop") => &[(
            "<T extends string | ((...args: any) => any)>(source: T, cb: ..., options?: WatchOptions<...> | undefined) => WatchStopHandle",
            "...",
            1,
        )],
        ("define-model-props-emits-1133", "parent-missing-required-model") => &[
            ("((value: number) => any)", "...", 2),
            (
                "((value: string) => any) | un...",
                "... | undefined; } & VNodeProps & AllowedComponent...",
                1,
            ),
            ("((value: string) => a...", "... | undefined; }", 1),
        ],
        ("imported-intersection-template-props-941", "undeclared-template-name") => {
            &[(" & {} & { ...; }", " & ... & ...", 1)]
        }
        ("required-camel-case-props-3791", "wide-props-missing-required-title")
        | ("whole-props-checker-bounds-3634", "wide-props-missing-required-title") => &[
            ("readonly { ...; }[]", "...", 2),
            ("(() => any)", "...", 2),
            (
                " & AllowedComp...",
                " & AllowedComponentProps & ComponentCu...",
                1,
            ),
        ],
        ("with-defaults-macro-inference-5763", "reka-generic-vmodel-unsuppressed") => &[(
            "{ readonly [K in \"defaultOpen\" | ... 4 more ... | Extract<...>]-?: ...; }",
            "...",
            1,
        )],
        ("required-props-edges", "complete-attribute-boundaries")
        | ("whole-props-checker-bounds-3634", "attribute-only-required-props-edges") => {
            &[("((_value: string) => any)", "...", 10)]
        }
        _ => &[],
    }
}

pub(super) fn apply(project: &Path, pack: &str, case: &str, expected: &mut [Diagnostic]) {
    let edits = elisions(pack, case);
    if edits.is_empty() {
        return;
    }
    let executor = CorsaExecutor::new(project).expect("same project checker as the batch");
    let version = Command::new(executor.corsa_path())
        .arg("--version")
        .output()
        .expect("read native checker version");
    assert!(
        version.status.success() && version.stderr.is_empty(),
        "{version:?}"
    );
    let compact = std::str::from_utf8(&version.stdout).unwrap().trim() == "Version 7.1.2";
    for &(before, after, count) in edits {
        let mut found = 0;
        for row in &mut *expected {
            found += row.message.matches(before).count();
            if compact {
                row.message = row.message.replace(before, after);
            }
        }
        assert_eq!(
            found, count,
            "{pack}/{case} original occurrences of {before}"
        );
    }
}
