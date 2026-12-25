//! The private path product materializes the complete existing Rust product.

use crate::compile::targets_tests::{BUILDS, TARGET_LISTS, compile_alone, compile_together};
use crate::script::context::batch_epoch::tests::lock_epoch_state;
use crate::{
    SfcCompileExperimentalOptions, SfcCompileOptions, SfcParseOptions,
    compile_sfc_for_adapter_targets_with_shared_dependencies,
    compile_sfc_for_adapter_with_shared_dependencies, join_type_resolution_batch,
    with_batch_dependency_names,
};
use vize_atelier_core::{CodegenOptions, TemplateSyntaxMode, options::CustomElementMatcher};

#[test]
fn shared_products_match_owned_products_with_config_scripts_pug_and_target_orders() {
    let _lock = lock_epoch_state();
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(
        dir.path().join("tsconfig.json"),
        r#"{"compilerOptions":{"strict":true},"include":["*.vue","*.ts"]}"#,
    )
    .unwrap();
    std::fs::write(
        dir.path().join("model.ts"),
        "export interface Model { id: string }",
    )
    .unwrap();
    std::fs::write(dir.path().join("types.ts"), "import type { Model } from './model'; export interface Props extends Model { label: string }").unwrap();
    std::fs::write(dir.path().join("part.pug"), "span included\n").unwrap();
    let cases = [
        "<script setup lang=\"ts\">import type { Props } from './types'; const props = defineProps<Props>()</script><template><p>{{ props.label }}</p></template>",
        "<script lang=\"ts\">import type { Model } from './model'; const initial: Model = { id: 'a' }; export default { inheritAttrs: false }</script><script setup lang=\"ts\" generic=\"T extends Props\">import type { Props } from './types'; const props = defineProps<T>()</script><template><p>{{ props }}</p></template>",
        "<script setup lang=\"ts\">import type { Props } from './types'; defineProps<Props>()</script><template lang=\"pug\">div\n  include ./part.pug\n</template>",
        "<script setup lang=\"ts\">import type { Missing } from './types'; defineProps<Missing>()</script><template><p/></template>",
        "<template><p>inline control</p></template>",
    ];
    let path = dir
        .path()
        .join("Component.vue")
        .to_string_lossy()
        .into_owned();
    let _window = join_type_resolution_batch();
    with_batch_dependency_names(cases.len(), |names| {
        let mut successful = 0;
        let mut refused = 0;
        for source in cases {
            let descriptor = crate::parse_sfc(
                source,
                SfcParseOptions {
                    filename: path.as_str().into(),
                    ..Default::default()
                },
            )
            .unwrap();
            for build in BUILDS {
                let mut options = SfcCompileOptions::default();
                options.script.id = Some(path.as_str().into());
                options.style.id = path.as_str().into();
                options.template.is_prod = build.is_prod;
                let codegen = CodegenOptions {
                    source_map: build.source_map,
                    ..Default::default()
                };
                for targets in TARGET_LISTS {
                    let expected = compile_together(&descriptor, &path, build, targets);
                    let actual = compile_sfc_for_adapter_targets_with_shared_dependencies(
                        &descriptor,
                        &options,
                        targets,
                        TemplateSyntaxMode::Standard,
                        &CustomElementMatcher::default(),
                        &codegen,
                        &SfcCompileExperimentalOptions::default(),
                        build.nuxt_page_meta,
                        None,
                        names,
                    )
                    .into_owned();
                    assert_eq!(actual.dependencies_shared, expected.dependencies_shared);
                    assert_eq!(
                        serde_json::to_value(&actual.results).unwrap(),
                        serde_json::to_value(&expected.results).unwrap(),
                        "targets {targets:?}: {source}"
                    );
                    for target in targets {
                        let expected = compile_alone(&descriptor, &path, build, target);
                        let mut options = options.clone();
                        options.template.ssr = target.ssr;
                        options.vapor = target.vapor;
                        let actual = compile_sfc_for_adapter_with_shared_dependencies(
                            &descriptor,
                            options,
                            TemplateSyntaxMode::Standard,
                            CustomElementMatcher::default(),
                            codegen.clone(),
                            target.script_output,
                            SfcCompileExperimentalOptions::default(),
                            build.nuxt_page_meta,
                            None,
                            names,
                        )
                        .map(|product| product.into_owned());
                        successful += usize::from(actual.is_ok());
                        refused += usize::from(actual.is_err());
                        assert_eq!(
                            serde_json::to_value(&actual).unwrap(),
                            serde_json::to_value(&expected).unwrap(),
                            "target {target:?}: {source}"
                        );
                    }
                }
            }
        }
        assert!(successful > 100);
        assert!(refused > 0);
    });
}
