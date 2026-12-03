use super::generate_vue_content_mapper_transform;
use std::path::Path;

const REPORTED: &str = include_str!(
    "../../../../../../../tests/_fixtures/differential/typechecker/component-tag-navigation-14311/Parent.vue.txt"
);

#[test]
fn reported_component_tags_all_participate_in_references() {
    let result = generate_vue_content_mapper_transform(Path::new("Parent.vue"), REPORTED)
        .expect("reported parent");
    let template = REPORTED.find("<template>").unwrap();
    let uses = REPORTED
        .match_indices("MyCard")
        .chain(REPORTED.match_indices("my-card"))
        .filter(|(offset, _)| *offset > template)
        .collect::<Vec<_>>();
    assert_eq!(uses.len(), 5);
    for (start, tag) in uses {
        let span = result
            .mappings
            .iter()
            .find(|span| {
                let s = span.0;
                s[2] == start
                    && s[3] == tag.len()
                    && s[5] & (1 << 6) != 0
                    && result.text.get(s[0]..s[0] + s[1]) == Some("MyCard")
            })
            .unwrap_or_else(|| {
                panic!(
                    "missing references for {tag} at {start}: {:?}",
                    result.mappings
                )
            });
        if tag == "MyCard" {
            assert_eq!(span.0[4], 0, "same-spelled tags must be verbatim");
            assert_ne!(span.0[5] & (1 << 8), 0, "closing tags must support rename");
        } else {
            assert_eq!(span.0[4], 2, "kebab tags need alias geometry");
            assert_eq!(
                span.0[5] & (1 << 8),
                0,
                "v1 cannot write case-changing edits"
            );
        }
    }
}

#[test]
fn nested_and_self_closing_components_keep_distinct_tag_owners() {
    let source = REPORTED.replace("<MyCard>text</MyCard>", "<MyCard><MyCard /></MyCard   >");
    let result = generate_vue_content_mapper_transform(Path::new("Parent.vue"), &source)
        .expect("nested parent");
    let closing = source.find("</MyCard   >").unwrap() + 2;
    let same_name = result
        .mappings
        .iter()
        .filter(|span| {
            span.0[2] == closing && span.0[3] == "MyCard".len() && span.0[5] & (1 << 8) != 0
        })
        .count();
    assert_eq!(
        same_name, 1,
        "each end tag has exactly one rename projection"
    );
}
