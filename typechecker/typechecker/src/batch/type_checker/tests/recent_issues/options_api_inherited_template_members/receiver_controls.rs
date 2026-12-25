//! Negative callable receiver controls are separate from the original five errors.
use super::*;

pub(super) fn shared_with_receiver_methods() -> String {
    assert_eq!(
        FILES[1].1.matches("greet(name: string)").count(),
        1,
        "the original explicit-this fixture edit must apply exactly once"
    );
    let overloads = "function overloaded(this: { currentDevice: string }, value: string): string;\nfunction overloaded(this: { currentDevice: string }, value: number): number;\nfunction overloaded(this: { currentDevice: string }, value: string | number): string | number { return value; }\n";
    FILES[1].1.replace("export const shared", &cstr!("{overloads}export const shared"))
        .replace("methods: {", "methods: {\n    overloaded,\n    identity<T>(this: { currentDevice: string }, value: T): T { return value; },")
        .replace("greet(name: string)", "greet(this: { currentDevice: string }, name: string)").into()
}

fn portable_negative(message: &str) -> String {
    const MISSING: &str = "Property 'missingInherited' does not exist on type '";
    if let Some(rest) = message.strip_prefix(MISSING)
        && rest.starts_with("CreateComponentPublicInstance")
        && rest.ends_with("'.")
    {
        return cstr!("{MISSING}<authored instance>'.");
    }
    const THIS: &str = "The 'this' context of type '";
    const NUMBER: &str = "' is not assignable to method's 'this' of type 'number'.";
    if let Some(rest) = message.strip_prefix(THIS)
        && rest.starts_with("CreateComponentPublicInstance")
        && rest.ends_with(NUMBER)
    {
        return cstr!("{THIS}<authored instance>{NUMBER}");
    }
    String::from(message)
}

#[test]
fn absent_call_generic_argument_and_wrong_receiver_keep_their_complete_errors() {
    // Expected before observing results; only the preauthenticated controller
    // may select the supplemental provider. Unknown roles never run a case.
    let expected_exit = match std::env::var("VIZE_TEST_INHERITED_PROVIDER_ROLE") {
        Err(std::env::VarError::NotPresent) => None,
        Ok(role) if role == "a183-ts7.1" => Some(2),
        _ => panic!("unknown inherited-provider source role"),
    };

    let Some(native) = resolve_test_tsgo_binary() else {
        assert!(
            std::env::var_os("VIZE_TEST_REQUIRE_TSGO").is_none(),
            "native receiver negatives are required"
        );
        return;
    };
    let exit = expected_exit
        .unwrap_or_else(|| davinci_test_support::native_exit::diagnostic_exit(&native).unwrap());
    check_negative_receivers(&native, exit);
}

#[test]
#[ignore = "requires the separately pinned TypeScript 7.1.2 Linux host"]
fn typescript_712_negative_receivers() {
    let native = resolve_test_tsgo_binary().expect("7.1.2 native checker required");
    let version = std::process::Command::new(&native)
        .arg("--version")
        .output()
        .unwrap();
    assert!(version.status.success());
    assert_eq!(version.stdout, b"Version 7.1.2\n");
    assert_eq!(version.stderr, b"");
    // TypeScript 7.1 exits 2 on a project with diagnostics. The three
    // complete receiver diagnostics must still match the 7.0 controls.
    check_negative_receivers(&native, 2);
}

fn check_negative_receivers(native: &std::path::Path, expected_exit: i32) {
    let shared = shared_with_receiver_methods();
    let mut records = Vec::new();
    for (label, expression, shared, code, message) in [
        (
            "missing-callee",
            "missingInherited()",
            shared.clone(),
            2339,
            "Property 'missingInherited' does not exist on type '<authored instance>'.",
        ),
        (
            "generic-argument",
            "identity<number>('bad')",
            shared.clone(),
            2345,
            "Argument of type 'string' is not assignable to parameter of type 'number'.",
        ),
        (
            "wrong-receiver",
            "greet('x')",
            shared
                .replace(
                    "greet(this: { currentDevice: string }, name: string)",
                    "greet(this: number, name: string)",
                )
                .into(),
            2684,
            "The 'this' context of type '<authored instance>' is not assignable to method's 'this' of type 'number'.",
        ),
    ] {
        let source = cstr!(
            "<template>\n  <p>{{{{ {expression} }}}}</p>\n</template>\n<script lang=\"ts\">\nimport {{ defineComponent }} from 'vue'\nimport {{ shared }} from './shared'\nexport default defineComponent({{ mixins: [shared] }})\n</script>\n"
        );
        let files = [
            ("src/shared.ts", shared.as_str()),
            ("src/Negative.vue", source.as_str()),
            FILES[5],
        ];
        let root = create_project_case(label, &files);
        let _cleanup = ProjectCleanup(&root);
        let mut checker = BatchTypeChecker::with_options_and_corsa_path(
            &root,
            BatchTypeCheckerOptions::default(),
            Some(native),
        )
        .expect("negative receiver checker");
        checker.enable_options_api();
        checker.scan_project().expect("negative receiver scan");
        let result = checker.check_project().expect("negative receiver check");
        retain_complete_result(&checker, &root, &native, &result, &files, label)
            .expect("retain whole negative source and ordered result before verdict");
        let actual = serde_json::json!({"exitCode":result.exit_code,"success":result.success,
            "diagnostics":result.diagnostics.iter().map(|d|serde_json::json!({
                "file":d.file,"line":d.line,"column":d.column,"code":d.code,"severity":d.severity,
                "message":portable_negative(&d.message),"blockType":d.block_type.as_ref().map(|b|cstr!("{b:?}"))})).collect::<Vec<_>>()});
        let expected = serde_json::json!({"exitCode":expected_exit,"success":false,"diagnostics":[{
            "file":root.join("src/Negative.vue"),"line":1,"column":if code==2345 { 25 } else { 8 },
            "code":code,"severity":1,"message":message,"blockType":"Template"}]});
        records.push((label, actual, expected));
        drop(checker);
        std::fs::remove_dir_all(&root).expect("remove completed negative receiver fixture");
    }
    for (label, actual, expected) in records {
        assert_eq!(actual, expected, "whole negative receiver vector: {label}");
    }
}
