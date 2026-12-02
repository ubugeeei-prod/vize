//! A wide module's targets are read on a few threads: the compile returns
//! what one thread reading them in turn returns, and reads each file once.

use super::super::super::batch_epoch::{join_type_resolution_batch, tests::lock_epoch_state};
use super::super::work::take;
use super::temp_project_dir;

const MODELS: usize = 300;

#[test]
fn a_wide_barrel_is_read_once_per_module_by_a_standalone_compile() {
    let _lock = lock_epoch_state();
    let project = temp_project_dir("wide-barrel-read-ahead");
    let models = project.join("models");
    std::fs::create_dir_all(&models).unwrap();
    let mut barrel = String::new();
    for index in 0..MODELS {
        std::fs::write(
            models.join(format!("Model{index}.ts")),
            format!("export interface Model{index} {{ field{index}: string }}\n"),
        )
        .unwrap();
        barrel.push_str(&format!("export * from './Model{index}'\n"));
    }
    std::fs::write(models.join("index.ts"), barrel).unwrap();
    let parent = project.join("Parent.vue");
    let last = MODELS - 1;
    let source = format!(
        "import type {{ Model{last} }} from './models'\nconst props = defineProps<Model{last}>()\n"
    );

    // A compile call outside a held window opens a window of its own, as
    // the dev server's compile of one edited component does.
    let compile = || {
        let _window = join_type_resolution_batch();
        let mut ctx = super::super::ScriptCompileContext::new(&source);
        let collected = ctx
            .try_collect_imported_types_from_path(
                &source,
                parent.to_string_lossy().as_ref(),
                true,
                None,
            )
            .unwrap();
        ctx.merge_declarations(&collected.declarations);
        ctx.analyze();
        ctx.bindings
            .bindings
            .get(format!("field{last}").as_str())
            .cloned()
    };
    for round in ["first", "again"] {
        take();
        assert_eq!(compile(), Some(crate::types::BindingType::Props), "{round}");
        let work = take();
        assert!(
            work.source_reads <= MODELS + 1,
            "{round}: no module is read twice ({} reads)",
            work.source_reads
        );
        assert_eq!(work.modules, MODELS + 1, "{round}: every module is walked");
    }

    let _ = std::fs::remove_dir_all(project);
}
