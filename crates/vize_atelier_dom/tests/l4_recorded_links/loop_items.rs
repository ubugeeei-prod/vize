//! Loop items with static props, whole modules and maps.

use super::{assert_recorded_maps, compat, recorded, surfaces};

/// A loop item without a key writes its props object on its own, static
/// props unlinked: the whole module and map are the compatibility ones, on
/// every surface.
#[test]
fn recorded_loop_items_with_a_static_ref_keep_the_compatibility_modules_and_maps() {
    for surface in surfaces() {
        for source in [
            r#"<Foo v-for="item in items" ref="rows" />"#,
            r#"<Foo v-for="item in items" ref="rows" :label="item" />"#,
            r#"<Foo v-for="item in items" ref="rows" class="row" title="t" />"#,
            r#"<Foo v-for="item in items" :key="item" ref="rows" title="t" />"#,
            r#"<Bar v-for="(item, index) in items" ref="rows" :at="index" />"#,
            r#"<li v-for="item in items" ref="rows">{{ item }}</li>"#,
            r#"<template v-for="item in items"><Foo ref="rows" title="t" /></template>"#,
        ] {
            assert_eq!(
                recorded(source, &surface).expect("recorded loop item"),
                compat(source, &surface.compat).expect("compatibility loop item"),
                "{} / {source}: whole module and map",
                surface.name
            );
        }
    }
}

/// Every loop position over every item kind and prop set, compared wherever
/// both lanes write the same module.
#[test]
fn recorded_loop_items_keep_the_compatibility_maps_for_every_item_shape() {
    let mut cases = Vec::new();
    for tag in [
        "li",
        "Foo",
        "Bar",
        "component :is=\"ok\"",
        "slot name=\"row\"",
    ] {
        let close = tag.split(' ').next().unwrap_or(tag);
        for props in [
            "",
            " ref=\"msg\"",
            " ref=\"rows\" class=\"a\"",
            " id=\"i\"",
            " ref=\"rows\" :title=\"item\"",
            " :ref=\"rows\" class=\"a\"",
            " class=\"a\" :class=\"cls\" style=\"color: red\"",
            " title=\"t\" v-bind=\"msg\"",
            " title=\"t\" @click=\"handler\"",
            " title=\"t\" @click=\"handler(item)\" v-on=\"msg\"",
            " disabled v-model=\"msg\"",
            " title=\"t\" v-show=\"ok\"",
            " title=\"t\" v-once",
        ] {
            for (open, loops) in [
                ("", " v-for=\"item in items\""),
                ("", " v-for=\"item in items\" :key=\"item\""),
                ("", " v-for=\"(item, key, index) in items\" :key=\"index\""),
                ("", " v-for=\"item in 3\" key=\"fixed\""),
                ("", " v-for=\"item in items\" v-if=\"ok\""),
                (
                    "<div><template v-for=\"item in items\">|</template></div>",
                    "",
                ),
                (
                    "<template v-for=\"item in items\" :key=\"item\">|<b/></template>",
                    "",
                ),
                (
                    "<template v-for=\"item in items\"><p title=\"p\">|</p></template>",
                    "",
                ),
                (
                    "<template v-for=\"item in items\"><p v-if=\"ok\"/><template v-else>|</template></template>",
                    "",
                ),
                (
                    "<Foo><template #default=\"{ item }\">|</template></Foo>",
                    "",
                ),
                (
                    "<Foo><template v-for=\"item in items\" #[item]>|</template></Foo>",
                    "",
                ),
            ] {
                for body in ["", "x", "{{ item }}"] {
                    let item = format!("<{tag}{loops}{props}>{body}</{close}>");
                    let source = if open.is_empty() {
                        item
                    } else {
                        open.replace('|', &item)
                    };
                    cases.push(source);
                }
            }
        }
    }
    let cases: Vec<(&str, &str)> = cases
        .iter()
        .map(|case| (case.as_str(), case.as_str()))
        .collect();
    assert_eq!((cases.len(), assert_recorded_maps(&cases)), (2145, 5816));
}
