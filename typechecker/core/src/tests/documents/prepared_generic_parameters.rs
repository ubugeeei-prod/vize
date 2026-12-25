//! Every mapper option set prepares the generic parameters of a document once.

use crate::virtual_ts::generic_parameters::preparation_count;

#[test]
fn all_mapper_options_reuse_one_prepared_plan() {
    let source = "<script setup lang=\"ts\" generic=\"const T extends 'a,b'\">defineProps<{ value: T }>()</script><template>{{ value }}</template>";
    for bits in 0..16u8 {
        let options = vize_content_mapper_typechecker::ContentMapperTransformOptions::default()
            .with_options_api(bits & 1 != 0)
            .with_preserve_unused_diagnostics(bits & 2 != 0)
            .with_check_javascript(bits & 4 != 0)
            .with_external_component_attrs_module(bits & 8 != 0);
        let before = preparation_count(false);
        let result =
            vize_content_mapper_typechecker::generate_vue_content_mapper_transform_with_options(
                std::path::Path::new("src/Comma.vue"),
                source,
                options,
            )
            .unwrap();
        assert!(result.diagnostics.is_empty());
        assert!(!result.text.is_empty());
        assert_eq!(preparation_count(false) - before, 1);
    }
}
