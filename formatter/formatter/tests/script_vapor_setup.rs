//! `<script vapor>` without `setup` is the SFC's setup block, as
//! `@vue/compiler-sfc` reads it: it formats beside a normal `<script>`, which
//! sorts before it, and a second setup block is a duplicate.
use vize_formatter::{FormatOptions, format_sfc};

const INPUT: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-script-vapor-setup/App.vue.txt"
);
const EXPECTED: &str = include_str!(
    "../../../tests/_fixtures/differential/formatter/sfc-script-vapor-setup/reference.expected.txt"
);

fn assert_fixed_point(input: &str, expected: &str, options: &FormatOptions) {
    let mut current: vize_shared_lib::String = input.into();
    for pass in 0..3 {
        let result = format_sfc(&current, options).expect("format");
        assert_eq!(result.code.as_str(), expected, "pass {pass}");
        assert_eq!(result.changed, current.as_str() != expected, "pass {pass}");
        current = result.code;
    }
}

#[test]
fn script_vapor_formats_beside_a_normal_script() {
    assert_fixed_point(INPUT, EXPECTED, &FormatOptions::default());
}

#[test]
fn unsorted_blocks_keep_script_vapor_first() {
    let options = FormatOptions {
        sort_blocks: false,
        ..FormatOptions::default()
    };
    let output = format_sfc(INPUT, &options).expect("format");
    assert_eq!(
        output.code.as_str(),
        "<script lang=\"ts\" vapor>\nimport { ref } from \"vue\";\nconst count = ref(0);\n</script>\n\n\
         <script lang=\"ts\">\nexport default { name: \"Counter\" };\n</script>\n\n\
         <template>\n  <button type=\"button\" @click=\"count++\">{{ count }}</button>\n</template>\n"
    );
}

#[test]
fn script_vapor_beside_script_setup_is_a_duplicate_setup_block() {
    let error = format_sfc(
        "<script setup>const a = 1</script>\n<script vapor>const b = 2</script>\n",
        &FormatOptions::default(),
    )
    .expect_err("duplicate setup block");
    assert_eq!(
        error.to_string(),
        "Failed to parse SFC: SFC can only contain one <script setup> block"
    );
}
