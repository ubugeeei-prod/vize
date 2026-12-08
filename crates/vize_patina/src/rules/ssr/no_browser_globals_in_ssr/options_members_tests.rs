//! Template names an Options API component defines never read browser globals.

use super::tests::lint_sfc_with_only_this_rule;

/// The names `source` reports, in report order.
fn names(source: &str) -> Vec<std::string::String> {
    lint_sfc_with_only_this_rule(source)
        .iter()
        .map(|message| {
            message
                .as_str()
                .strip_prefix('\'')
                .and_then(|rest| {
                    rest.strip_suffix("' is a browser-only global and is not available in SSR")
                })
                .expect("browser-global message")
                .to_owned()
        })
        .collect()
}

/// The names reported for a template that reads `open`, `close`, `history`
/// and `top` under `script`.
fn reported(script: &str) -> Vec<std::string::String> {
    names(&format!(
        "{script}<template>\n  <div v-if=\"open\" :style=\"{{ top }}\" @click=\"close\">{{{{ history }}}}</div>\n</template>\n"
    ))
}

fn options(body: &str) -> std::string::String {
    format!("<script>\nexport default {{\n{body}\n}}\n</script>\n")
}

fn none() -> Vec<std::string::String> {
    Vec::new()
}

#[test]
fn every_literal_member_group_shadows_the_global() {
    for body in [
        "  props: { open: Boolean, top: Number },\n  data() {\n    return { history: [] }\n  },\n  methods: {\n    close() {},\n  },",
        "  props: ['open', 'top'],\n  data: () => ({ history: [] }),\n  computed: {\n    close() {\n      return () => {}\n    },\n  },",
        "  inject: ['open', 'close'],\n  setup() {\n    return { history: [], top: 0 }\n  },",
    ] {
        assert_eq!(reported(&options(body)), none(), "{body}");
    }
}

#[test]
fn define_component_options_shadow_the_global() {
    let script = "<script lang=\"ts\">\nimport { defineComponent } from 'vue'\nexport default defineComponent({\n  props: ['open', 'top'],\n  emits: ['close'],\n  setup(props, { emit }) {\n    const close = () => emit('close')\n    return { close, history: [] }\n  },\n})\n</script>\n";
    assert_eq!(reported(script), none());
}

#[test]
fn names_the_component_does_not_define_are_still_reported() {
    assert_eq!(
        reported(&options("  data() {\n    return { open: false }\n  },")),
        ["top", "close", "history"]
    );
    assert_eq!(
        reported(&options("  name: 'Panel',")),
        ["open", "top", "close", "history"]
    );
    assert_eq!(reported(""), ["open", "top", "close", "history"]);
}

#[test]
fn members_from_outside_the_file_may_define_any_template_name() {
    for body in [
        "  mixins: [modal],",
        "  extends: Base,",
        "  computed: {\n    ...mapState(['open']),\n  },",
        "  ...shared,",
    ] {
        assert_eq!(reported(&options(body)), none(), "{body}");
    }
    assert_eq!(
        reported("<script>\nimport options from './options'\nexport default options\n</script>\n"),
        none()
    );
}

#[test]
fn pinned_components_report_no_read_of_their_own_members() {
    for source in [
        include_str!(
            "../../../../../../tests/_fixtures/differential/linter/ssr-browser-globals-options-members/OptionsMembers.vue.txt"
        ),
        include_str!(
            "../../../../../../tests/_fixtures/differential/linter/ssr-browser-globals-options-members/DefineComponentSetup.vue.txt"
        ),
    ] {
        assert_eq!(names(source), none(), "{source}");
    }
}

#[test]
fn pinned_control_reports_the_names_its_options_do_not_define() {
    assert_eq!(
        names(include_str!(
            "../../../../../../tests/_fixtures/differential/linter/ssr-browser-globals-options-members/UndefinedMemberControl.vue.txt"
        )),
        ["close", "window"]
    );
}
