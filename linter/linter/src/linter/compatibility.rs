use super::config::Linter;
use vize_shared_lib::{String, config::VueVersion};

impl Linter {
    /// Apply project-wide Vue dialect compatibility to lint rules.
    #[inline]
    pub fn with_vue_version(mut self, version: Option<VueVersion>) -> Self {
        self.requested_vue_version = version;
        if version.is_some_and(VueVersion::is_legacy) {
            self.disabled_rules
                .insert(String::from("vue/no-v-for-template-key-on-child"));
            self.disabled_rules
                .insert(String::from("vue/prefer-props-shorthand"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-slot-attribute"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-v-bind-sync"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-v-on-native-modifier"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-slot-scope-attribute"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-scope-attribute"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-v-on-number-modifiers"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-functional-template"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-filter"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-html-element-is"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-inline-template"));
            self.disabled_rules
                .insert(String::from("vue/no-deprecated-router-link-tag-prop"));
            self.disabled_rules
                .insert(String::from("script/no-deprecated-destroyed-lifecycle"));
            self.disabled_rules
                .insert(String::from("script/no-deprecated-dollar-listeners-api"));
            self.disabled_rules
                .insert(String::from("script/no-deprecated-dollar-scopedslots-api"));
            self.disabled_rules
                .insert(String::from("script/no-deprecated-events-api"));
            self.disabled_rules
                .insert(String::from("script/no-deprecated-props-default-this"));
            self.disabled_rules
                .insert(String::from("script/no-deprecated-data-object-declaration"));
            self.disabled_rules
                .insert(String::from("script/no-deprecated-delete-set"));
            self.disabled_rules
                .insert(String::from("script/no-deprecated-model-definition"));
            self.disabled_rules
                .insert(String::from("script/no-deprecated-vue-config-keycodes"));
            self.disabled_rules
                .insert(String::from("script/require-slots-as-functions"));
        }
        self
    }

    /// Apply project-wide SFC Vapor mode to lint rules.
    #[inline]
    pub fn with_vapor_mode(mut self, enabled: Option<bool>) -> Self {
        self.requested_vapor_mode = enabled;
        self.vapor_mode = enabled == Some(true);
        if enabled == Some(false) {
            self.disabled_rules
                .insert(String::from("script/no-get-current-instance"));
            self.disabled_rules
                .insert(String::from("script/no-next-tick"));
        }
        self
    }
}
