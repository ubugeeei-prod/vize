//! TypeScript's Node16/NodeNext resolver looks for `X.d.vue.ts` when a
//! declaration imports `./X.vue`. Keep the established `X.vue.d.ts` output
//! and add a forwarding declaration that resolves in every module mode.

use std::path::Path;

use crate::batch::CorsaResult;
use vize_carton::cstr;

pub(super) fn write_vue_resolution_bridges(out_dir: &Path) -> CorsaResult<()> {
    if !out_dir.exists() {
        return Ok(());
    }
    for entry in walkdir::WalkDir::new(out_dir) {
        let entry = entry?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(stem) = path
            .file_name()
            .and_then(|name| name.to_str())
            .and_then(|name| name.strip_suffix(".vue.d.ts"))
        else {
            continue;
        };
        // `X.vue.js` resolves to the existing `X.vue.d.ts` without an SFC or
        // arbitrary-extension setting in the consuming project.
        let target = serde_json::to_string(cstr!("./{stem}.vue.js").as_str())?;
        let bridge = cstr!("export {{ default }} from {target};\nexport * from {target};\n");
        std::fs::write(
            path.with_file_name(cstr!("{stem}.d.vue.ts").as_str()),
            bridge.as_str(),
        )?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bridges_retain_defaults_named_exports_and_existing_declaration_maps() {
        let root = tempfile::tempdir().unwrap();
        let nested = root.path().join("components");
        std::fs::create_dir(&nested).unwrap();
        let original = "export interface Props { name: string }\ndeclare const C: new () => { $props: Props };\nexport default C;\n//# sourceMappingURL=Greeting.vue.d.ts.map\n";
        std::fs::write(nested.join("Greeting.vue.d.ts"), original).unwrap();
        std::fs::write(nested.join("Greeting.vue.d.ts.map"), "{}").unwrap();
        std::fs::write(root.path().join("index.d.ts"), "export {};").unwrap();
        write_vue_resolution_bridges(root.path()).unwrap();
        assert_eq!(
            std::fs::read_to_string(nested.join("Greeting.d.vue.ts")).unwrap(),
            "export { default } from \"./Greeting.vue.js\";\nexport * from \"./Greeting.vue.js\";\n"
        );
        assert_eq!(
            std::fs::read_to_string(nested.join("Greeting.vue.d.ts")).unwrap(),
            original
        );
        assert_eq!(
            std::fs::read_to_string(nested.join("Greeting.vue.d.ts.map")).unwrap(),
            "{}"
        );
        assert!(!root.path().join("index.d.d.ts.ts").exists());
    }
}
