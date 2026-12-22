//! A `.jsx`/`.tsx` file that does not parse has one problem: its syntax error.

use super::{JsxCheckProject, assert_clean, corsa_requirement, resolve_test_corsa_path};
use serde_json::{Value, json};

macro_rules! fixture {
    ($name:literal) => {
        include_str!(concat!(
            "../../../../tests/_fixtures/differential/typechecker/malformed-jsx-source/src/",
            $name
        ))
    };
}

#[test]
fn unparsed_modules_report_only_their_syntax_error() {
    let Some(corsa_path) = corsa_requirement::required_or_skip(resolve_test_corsa_path()) else {
        return;
    };
    let project = JsxCheckProject::new("malformed", corsa_path, false);
    let broken = fixture!("Broken.tsx.txt");
    let call = fixture!("Call.tsx.txt");
    let user = fixture!("use.ts.txt");
    project.write("src/Broken.tsx", broken);
    project.write("src/Call.tsx", call);
    project.write("src/use.ts", user);

    let output = project.check();
    let report: Value = serde_json::from_str(&output.stdout).unwrap();
    // An importer still sees the types that TypeScript recovered.
    assert_eq!(
        report["files"],
        json!([
            {
                "file": "src/Broken.tsx",
                "diagnostics": ["error:5:42 JSX parse error: Expected `>` but found `,`"],
            },
            {
                "file": "src/Call.tsx",
                "diagnostics": ["error:1:41 JSX parse error: Unexpected token"],
            },
            {
                "file": "src/use.ts",
                "diagnostics": [
                    "error:3:14 [TS2322] Type 'number' is not assignable to type 'string'.",
                ],
            },
        ])
    );
    let printed_sources = output
        .stderr
        .lines()
        .filter(|line| line.starts_with("src/"))
        .collect::<Vec<_>>();
    assert_eq!(printed_sources, Vec::<&str>::new());

    project.write("src/Broken.tsx", &broken.replace("</p,", "</p>,"));
    project.write("src/Call.tsx", &call.replace("1, ;", "1, 2);"));
    project.write(
        "src/use.ts",
        &user.replace("string = count", "number = count"),
    );
    assert_clean(project.check());
}
