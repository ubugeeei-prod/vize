//! Nested registrations must name constructors without expanding every child.

use std::path::Path;

use super::{
    create_case, emit_declarations, project_diagnostics, resolve_javascript_tsc,
    resolve_test_tsgo_binary, write_downstream, write_tsconfig,
};

const COMPONENTS: usize = 12;
const MODEL: &str =
    "export interface Entity { id: number; label: string; details: { rank: number } }\n";
const MIXIN: &str = r#"import { defineComponent } from 'vue';
export const shared = defineComponent({
  data() { return { revision: 0 }; },
  computed: { revisionLabel(): string { return String(this.revision); } },
});
"#;

fn component(index: usize) -> String {
    let child = if index + 1 < COMPONENTS {
        format!("import Child from './Component{}.vue';\n", index + 1)
    } else {
        String::new()
    };
    let registration = if child.is_empty() { "" } else { "Child" };
    let template = if child.is_empty() {
        String::new()
    } else {
        "<Child :value=\"value\" :model-value=\"modelValue\" @select=\"choose\" />".into()
    };
    let computed = (0..12)
        .map(|metric| {
            format!(
                "    metric{metric}(): number {{ return this.value.details.rank + {} + this.revision; }},\n",
                index + metric
            )
        })
        .collect::<String>();
    format!(
        r#"<script lang="ts">
import {{ defineComponent, type PropType }} from 'vue';
import type {{ Entity }} from './model';
import {{ shared }} from './mixin';
{child}export default defineComponent({{
  name: 'Component{index}',
  mixins: [shared],
  components: {{ {registration} }},
  props: {{ value: {{ type: Object as PropType<Entity>, required: true }}, modelValue: {{ type: String, required: true }} }},
  emits: {{ select: (value: Entity) => typeof value.id === 'number' }},
  data() {{ return {{ selected: null as Entity | null }}; }},
  computed: {{
    display(): string {{ return this.value.label + this.modelValue; }},
{computed}  }},
  methods: {{ choose(value: Entity): void {{ this.selected = value; this.$emit('select', value); }} }},
}});
</script>
<template><section><h2>{{{{ display }}}} {{{{ revisionLabel }}}}</h2>{template}</section></template>
"#
    )
}

fn consumer() -> String {
    let mut source = String::from("type IsAny<T> = 0 extends 1 & T ? true : false;\n");
    for index in [0, COMPONENTS / 2, COMPONENTS - 1] {
        source.push_str(&format!(
            r#"import Component{index} from '../types/Component{index}.vue';
declare const value{index}: InstanceType<typeof Component{index}>;
const label{index}: string = value{index}.display;
const metric{index}: number = value{index}.metric0;
const revision{index}: number = value{index}.revision;
const exact{index}: false = null as unknown as IsAny<typeof value{index}.value>;
const props{index}: InstanceType<typeof Component{index}>['$props'] = {{ value: {{ id: 1, label: 'one', details: {{ rank: 1 }} }}, modelValue: 'one' }};
value{index}.choose(props{index}.value);
// @ts-expect-error inherited data keeps its numeric type
const badRevision{index}: string = value{index}.revision;
// @ts-expect-error methods keep their authored parameter
value{index}.choose('wrong');
// @ts-expect-error required props survive the declaration graph
const missing{index}: InstanceType<typeof Component{index}>['$props'] = {{}};
// @ts-expect-error component props retain their object type
const badValue{index}: InstanceType<typeof Component{index}>['$props'] = {{ value: 1, modelValue: 'one' }};
// @ts-expect-error the public instance has no invented members
value{index}.nonexistent;
void [label{index}, metric{index}, revision{index}, exact{index}, props{index}, badRevision{index}, missing{index}, badValue{index}];
"#
        ));
    }
    source
}

pub(super) fn assert_strict_consumer(compiler: &Path, downstream: &Path) {
    let output = std::process::Command::new(compiler)
        .args([
            "--ignoreConfig",
            "--noEmit",
            "--strict",
            "--jsx",
            "preserve",
            "--module",
            "preserve",
            "--moduleResolution",
            "bundler",
            "--target",
            "ES2022",
            "--lib",
            "ES2022,DOM",
            "--skipLibCheck",
            "false",
            "--pretty",
            "false",
        ])
        .arg(downstream)
        .output()
        .expect("strict declaration consumer must run");
    assert!(
        output.status.success() && output.stdout.is_empty() && output.stderr.is_empty(),
        "{} rejected complete declarations:\n{}\n{}",
        compiler.display(),
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr),
    );
}

#[test]
fn registered_options_api_chains_emit_precise_declarations() {
    let Some(tsgo) = resolve_test_tsgo_binary() else {
        return;
    };
    let mut owned = vec![
        ("src/model.ts".to_owned(), MODEL.to_owned()),
        ("src/mixin.ts".to_owned(), MIXIN.to_owned()),
    ];
    owned.extend(
        (0..COMPONENTS).map(|index| (format!("src/Component{index}.vue"), component(index))),
    );
    let files: Vec<_> = owned
        .iter()
        .map(|(file, source)| (file.as_str(), source.as_str()))
        .collect();
    let root = create_case("options-api-registered-constructor-chain", &files);
    write_tsconfig(&root);
    assert!(project_diagnostics(&root, true).is_empty());
    let output = root.join("types");
    let declarations = emit_declarations(&root, &output, true, false);
    assert_eq!(declarations.len(), COMPONENTS + 3);
    for index in 0..COMPONENTS {
        assert!(output.join(format!("Component{index}.vue.d.ts")).is_file());
    }
    let downstream = write_downstream(&root, &consumer());
    assert_strict_consumer(&tsgo, &downstream);
    if let Some(tsc) = resolve_javascript_tsc() {
        assert_strict_consumer(&tsc, &downstream);
    }
    let _ = std::fs::remove_dir_all(root);
}
