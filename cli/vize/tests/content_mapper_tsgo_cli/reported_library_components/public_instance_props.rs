//! Public instance props through the installed Vue Test Utils selector types.

use super::{
    PathBuf, TSGO_ENV, assert_success, check_project, install_inputs, install_mapper_manifest,
    install_vue_package, workspace_root,
};

const CONTROLS: &str = r#"import { mount } from '@vue/test-utils';
import Dialog from './Dialog.vue';
import Page from './Page.vue';

declare const instance: InstanceType<typeof Dialog>;
const wrapper = mount(Page);
const open: boolean = instance.open;
const title: string = wrapper.findComponent(Dialog).vm.title;
const props: boolean = instance.$props.open;
// @ts-expect-error props retain their declared value type
const wrong: string = instance.open;
// @ts-expect-error selector wrappers retain the declared prop type
const wrongWrapper: number = wrapper.findComponent(Dialog).vm.title;
// @ts-expect-error the public instance does not admit unknown members
instance.notDeclared;
// @ts-expect-error declared instance props are readonly
instance.open = false;
// @ts-expect-error instance props do not create kebab-case aliases
instance['not-declared'];
new Dialog({ open: true, title: 'hello' });
// @ts-expect-error constructor props remain typed
new Dialog({ open: 123, title: 'hello' });
// @ts-expect-error required constructor props remain required
new Dialog({ open: true });
"#;

#[test]
fn component_selectors_preserve_readonly_public_props_and_input_errors() {
    let Some(tsgo) = std::env::var_os(TSGO_ENV).map(PathBuf::from) else {
        eprintln!("skipping public instance props: {TSGO_ENV} is not set");
        return;
    };
    let cases = workspace_root().join("target/vize-tests/tests");
    std::fs::create_dir_all(&cases).unwrap();
    let project = tempfile::Builder::new()
        .prefix("public-instance-props-")
        .tempdir_in(&cases)
        .unwrap();
    let fixture =
        workspace_root().join("tests/_fixtures/differential/typechecker/public-instance-props");
    install_inputs(&fixture, project.path());
    install_mapper_manifest(project.path());
    install_vue_package(project.path());
    let test_utils = workspace_root().join("ui/core/node_modules/@vue/test-utils");
    let destination = project.path().join("node_modules/@vue/test-utils");
    std::fs::create_dir_all(destination.parent().unwrap()).unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(test_utils, destination).unwrap();
    #[cfg(windows)]
    std::os::windows::fs::symlink_dir(test_utils, destination).unwrap();
    assert_success(&check_project(&tsgo, project.path(), "tsconfig.json"));
    std::fs::write(project.path().join("controls.ts"), CONTROLS).unwrap();
    assert_success(&check_project(&tsgo, project.path(), "tsconfig.json"));

    let dialog = project.path().join("Dialog.vue");
    let original = std::fs::read_to_string(&dialog).unwrap();
    let emitted = original.replace(
        "</script>",
        "defineEmits<{ select: [value: number] }>();\n</script>",
    );
    std::fs::write(&dialog, emitted).unwrap();
    std::fs::write(
        project.path().join("events.ts"),
        "import Dialog from './Dialog.vue';\ndeclare const instance: InstanceType<typeof Dialog>;\ninstance.$emit('select', 1);\n// @ts-expect-error declared event payloads stay typed\ninstance.$emit('select', 'wrong');\n",
    )
    .unwrap();
    assert_success(&check_project(&tsgo, project.path(), "tsconfig.json"));
    std::fs::remove_file(project.path().join("events.ts")).unwrap();
    std::fs::write(dialog, original).unwrap();
    assert_success(&check_project(&tsgo, project.path(), "tsconfig.json"));
}
