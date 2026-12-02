use super::compile_sfc;
use crate::types::SfcCompileOptions;
use crate::{SfcParseOptions, parse_sfc};

#[test]
fn reported_memo_key_keeps_compound_expression_precedence() {
    let reported = r#"<script setup lang="ts">
defineProps<{ orders: { id?: number; state: string }[] }>();
</script>
<template>
  <p v-for="(order, index) in orders" :key="order.id ?? index" v-memo="[order.state]">x</p>
</template>"#;
    for key in [
        "order.id ?? index",
        "order.id || index",
        "c ? order.id : index",
        "order.id &amp;&amp; index",
        "(order.id, index)",
    ] {
        let source = reported.replace("order.id ?? index", key);
        let descriptor = parse_sfc(&source, SfcParseOptions::default()).expect("reported SFC");
        let result = compile_sfc(&descriptor, SfcCompileOptions::default()).expect("compile memo");
        let decoded = key.replace("&amp;", "&");
        assert!(
            result
                .code
                .contains(&format!("_cached.key === ({decoded}) && _isMemoSame")),
            "{}",
            result.code
        );
        let allocator = vize_carton::Allocator::new();
        let parsed =
            oxc_parser::Parser::new(&allocator, &result.code, oxc_span::SourceType::mjs()).parse();
        assert!(parsed.errors.is_empty(), "{:?}", parsed.errors);
    }
}
