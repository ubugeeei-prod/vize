#[cfg(feature = "napi")]
use napi_derive::napi;
use std::path::PathBuf;

mod attribute_ignore;
pub(super) use attribute_ignore::configure_patina_attribute_ignore;
#[cfg(feature = "napi")]
pub(super) use attribute_ignore::{
    validate_attribute_hyphenation_ignore, validate_attribute_hyphenation_ignore_tags,
};

/// Lint options for NAPI
#[cfg_attr(feature = "napi", napi(object))]
#[derive(Default)]
pub struct LintOptionsNapi {
    /// Output format: "text", "ansi", "plain", "json", "stylish", "markdown", "html", or "agent"
    pub format: Option<String>,
    /// Maximum number of warnings before failing
    pub max_warnings: Option<u32>,
    /// Report errors only
    pub quiet: Option<bool>,
    /// Automatically fix problems when diagnostics provide safe text edits
    pub fix: Option<bool>,
    /// Help display level: "full", "short", "none"
    pub help_level: Option<String>,
    /// Lint preset: "general-recommended", "essential", "incremental", "ecosystem", "opinionated", "nuxt", or "all"
    pub preset: Option<String>,
    /// Enable native type-aware lint rules
    pub type_aware: Option<bool>,
    /// Path to the Corsa executable used by type-aware lint rules
    pub corsa_path: Option<String>,
}

/// Lint result for NAPI
#[cfg_attr(feature = "napi", napi(object))]
pub struct LintResultNapi {
    /// Formatted output string
    pub output: String,
    /// Total number of errors
    pub error_count: u32,
    /// Total number of warnings
    pub warning_count: u32,
    /// Number of files linted
    pub file_count: u32,
    /// Time in milliseconds
    pub time_ms: f64,
}

/// Single-file Patina lint options for NAPI
#[cfg_attr(feature = "napi", napi(object))]
#[derive(Default)]
pub struct PatinaLintOptionsNapi {
    /// Vue dialect for rule compatibility, e.g. "2.7" or "3". Defaults to Vue 3.
    pub vue_version: Option<String>,
    /// Filename used for diagnostics
    pub filename: Option<String>,
    /// Locale code: "en", "ja", or "zh"
    pub locale: Option<String>,
    /// Help display level: "full", "short", or "none"
    pub help_level: Option<String>,
    /// Lint preset: "general-recommended", "essential", "incremental", "ecosystem", "opinionated", "nuxt", or "all"
    pub preset: Option<String>,
    /// Optional list of Patina rule names to enable
    pub enabled_rules: Option<Vec<String>>,
    /// Include existing native text edits in each structured diagnostic.
    pub include_fixes: Option<bool>,
    /// Enable native type-aware lint rules
    pub type_aware: Option<bool>,
    /// Path to the Corsa executable used by type-aware lint rules
    pub corsa_path: Option<String>,
    /// Casing for `vue/component-name-in-template-casing`: "PascalCase" or "kebab-case"
    pub component_name_in_template_casing: Option<String>,
    /// Casing for `script/custom-event-name-casing`: "lowercase", "camelCase", or "kebab-case"
    pub custom_event_name_casing: Option<String>,
    /// Options for `vue/no-mutating-props`
    pub no_mutating_props: Option<NoMutatingPropsOptionsNapi>,
    /// Options for `script/define-macros-order`
    pub define_macros_order: Option<DefineMacrosOrderOptionsNapi>,
    /// Options for `vue/sfc-element-order`
    pub sfc_element_order: Option<SfcElementOrderOptionsNapi>,
    /// Options for `vue/html-self-closing`
    pub html_self_closing: Option<HtmlSelfClosingOptionsNapi>,
    /// Style for `vue/v-on-event-hyphenation`: "always" or "never"
    pub v_on_event_hyphenation: Option<String>,
    /// Case-sensitive literal event-name substrings to exempt.
    pub v_on_event_hyphenation_ignore: Option<Vec<String>>,
    /// Opt into static event-name fixes; omitted keeps diagnostics only.
    pub v_on_event_hyphenation_autofix: Option<bool>,
    /// Style for `vue/attribute-hyphenation`: "always" or "never"
    pub attribute_hyphenation: Option<String>,
    /// Case-sensitive literal attribute-name substrings added to the built-in exemptions.
    pub attribute_hyphenation_ignore: Option<Vec<String>>,
    /// Exact authored tag names; regular-expression policies are unsupported.
    pub attribute_hyphenation_ignore_tags: Option<Vec<String>>,
    /// CLI-compatible `linter.ruleOptions` encoded as JSON.
    pub rule_options_json: Option<String>,
    /// Read the files imported macro types reach once per process instead of
    /// once per call. Only for a process that is one lint run, such as one
    /// Oxlint CLI run: the view lives until the process exits, and while it
    /// lives every type resolution in the process, compiles included, treats
    /// the files it read as unchanged.
    pub run_scoped_type_sources: Option<bool>,
}

/// No-mutating-props options for NAPI
#[cfg_attr(feature = "napi", napi(object))]
#[derive(Default)]
pub struct NoMutatingPropsOptionsNapi {
    pub shallow_only: Option<bool>,
}

/// Define-macros-order options for NAPI
#[cfg_attr(feature = "napi", napi(object))]
#[derive(Default)]
pub struct DefineMacrosOrderOptionsNapi {
    pub order: Option<Vec<String>>,
    pub define_expose_last: Option<bool>,
}

impl DefineMacrosOrderOptionsNapi {
    pub(super) fn validate(&self) -> Result<(), &'static str> {
        if self.define_expose_last.unwrap_or(false)
            && self
                .order
                .as_ref()
                .is_some_and(|order| order.iter().any(|name| name == "defineExpose"))
        {
            return Err(vize_shared_lib::config::DefineMacrosOrderOptions::EXPOSE_LAST_CONFLICT);
        }
        Ok(())
    }
}

/// SFC element order options for NAPI
#[cfg_attr(feature = "napi", napi(object))]
#[derive(Default)]
pub struct SfcElementOrderOptionsNapi {
    pub order: Option<Vec<serde_json::Value>>,
}

/// HTML self-closing options for NAPI
#[cfg_attr(feature = "napi", napi(object))]
#[derive(Default)]
pub struct HtmlSelfClosingOptionsNapi {
    pub html: Option<HtmlSelfClosingHtmlOptionsNapi>,
    pub svg: Option<String>,
    pub math: Option<String>,
}

/// HTML-family self-closing options for NAPI
#[cfg_attr(feature = "napi", napi(object))]
#[derive(Default)]
pub struct HtmlSelfClosingHtmlOptionsNapi {
    pub r#void: Option<String>,
    pub normal: Option<String>,
    pub component: Option<String>,
}

pub(super) enum PatinaPresetSelection {
    Builtin(vize_linter::LintPreset),
    Ecosystem,
    All,
}

pub(super) fn patina_locale_from_option(locale: Option<&str>) -> vize_linter::Locale {
    locale
        .and_then(vize_linter::Locale::parse)
        .unwrap_or_default()
}

pub(super) fn patina_help_level_from_option(help_level: Option<&str>) -> vize_linter::HelpLevel {
    match help_level {
        Some("none") => vize_linter::HelpLevel::None,
        Some("short") => vize_linter::HelpLevel::Short,
        _ => vize_linter::HelpLevel::Full,
    }
}

pub(super) fn patina_preset_from_option(preset: Option<&str>) -> PatinaPresetSelection {
    match preset {
        Some("general-recommended" | "GeneralRecommended" | "generalRecommended")
        | Some("happy-path" | "happy_path" | "happy" | "default" | "recommended") => {
            PatinaPresetSelection::Builtin(vize_linter::LintPreset::HappyPath)
        }
        Some("essential" | "Essential") => {
            PatinaPresetSelection::Builtin(vize_linter::LintPreset::Essential)
        }
        Some("incremental" | "Incremental") => {
            PatinaPresetSelection::Builtin(vize_linter::LintPreset::Incremental)
        }
        Some("ecosystem" | "Ecosystem" | "eco" | "Eco") => PatinaPresetSelection::Ecosystem,
        Some("opinionated" | "Opinionated" | "Opnionated" | "opnionated" | "strict") => {
            PatinaPresetSelection::Builtin(vize_linter::LintPreset::Opinionated)
        }
        Some("all") => PatinaPresetSelection::All,
        Some("nuxt" | "Nuxt") => PatinaPresetSelection::Builtin(vize_linter::LintPreset::Nuxt),
        _ => PatinaPresetSelection::Builtin(vize_linter::LintPreset::default()),
    }
}

pub(super) fn create_patina_linter(preset: PatinaPresetSelection) -> vize_linter::Linter {
    match preset {
        PatinaPresetSelection::Builtin(preset) => vize_linter::Linter::with_preset(preset),
        PatinaPresetSelection::Ecosystem => vize_linter::Linter::with_ecosystem(),
        PatinaPresetSelection::All => vize_linter::Linter::with_all(),
    }
}

pub(super) fn configure_type_aware_lint(
    linter: vize_linter::Linter,
    type_aware: Option<bool>,
    corsa_path: Option<String>,
) -> vize_linter::Linter {
    linter
        .with_type_aware_lint(type_aware.unwrap_or(false))
        .with_corsa_path(corsa_path.map(PathBuf::from))
}

#[expect(
    clippy::too_many_arguments,
    reason = "one argument per optional JS lint setting"
)]
pub(super) fn configure_patina_rule_options(
    mut linter: vize_linter::Linter,
    component_name_in_template_casing: Option<&str>,
    custom_event_name_casing: Option<&str>,
    no_mutating_props: Option<NoMutatingPropsOptionsNapi>,
    define_macros_order: Option<DefineMacrosOrderOptionsNapi>,
    sfc_element_order: Option<SfcElementOrderOptionsNapi>,
    html_self_closing: Option<HtmlSelfClosingOptionsNapi>,
    v_on_event_hyphenation: Option<&str>,
    attribute_hyphenation: Option<&str>,
) -> vize_linter::Linter {
    if let Some(casing) = component_name_in_template_casing.and_then(component_casing_from_option) {
        linter = linter.with_component_name_in_template_casing(casing);
    }
    if let Some(casing) = custom_event_name_casing.and_then(event_name_casing_from_option) {
        linter = linter.with_custom_event_name_casing(casing);
    }
    if let Some(options) = no_mutating_props.map(no_mutating_props_from_option) {
        linter = linter.with_no_mutating_props_options(options);
    }
    if let Some(options) = define_macros_order.map(define_macros_order_from_option) {
        linter = linter.with_define_macros_order(options);
    }
    if let Some(options) = sfc_element_order.map(sfc_element_order_from_option) {
        linter = linter.with_sfc_element_order_options(options);
    }
    if let Some(options) = html_self_closing.map(html_self_closing_from_option) {
        linter = linter.with_html_self_closing_options(options);
    }
    if let Some(style) = v_on_event_hyphenation.and_then(v_on_event_hyphenation_style) {
        linter = linter.with_v_on_event_hyphenation(style);
    }
    if let Some(style) = attribute_hyphenation.and_then(attribute_hyphenation_style) {
        linter = linter.with_attribute_hyphenation(style);
    }
    linter
}

pub(super) fn validate_event_hyphenation_ignore(ignore: &[String]) -> Result<(), &'static str> {
    vize_shared_lib::config::VOnEventHyphenationOptions {
        ignore: ignore.iter().map(|entry| entry.as_str().into()).collect(),
        ..Default::default()
    }
    .validate()
}

pub(super) fn configure_patina_event_ignore(
    linter: vize_linter::Linter,
    style: Option<&str>,
    ignore: Option<&[String]>,
    autofix: Option<bool>,
) -> vize_linter::Linter {
    match (ignore, autofix) {
        (None, None) => linter,
        (ignore, autofix) => linter.with_v_on_event_hyphenation_policy(
            style
                .and_then(v_on_event_hyphenation_style)
                .unwrap_or_default(),
            ignore
                .unwrap_or_default()
                .iter()
                .map(|entry| entry.as_str().into())
                .collect(),
            autofix.unwrap_or(false),
        ),
    }
}

fn define_macros_order_from_option(
    options: DefineMacrosOrderOptionsNapi,
) -> vize_shared_lib::config::DefineMacrosOrderOptions {
    vize_shared_lib::config::DefineMacrosOrderOptions {
        order: options
            .order
            .map(|order| order.into_iter().map(Into::into).collect())
            .unwrap_or_else(|| vize_shared_lib::config::DefineMacrosOrderOptions::default().order),
        define_expose_last: options.define_expose_last.unwrap_or(false),
    }
}

pub(super) fn component_casing_from_option(
    value: &str,
) -> Option<vize_linter::rules::ComponentCasing> {
    match value {
        "PascalCase" => Some(vize_linter::rules::ComponentCasing::PascalCase),
        "kebab-case" => Some(vize_linter::rules::ComponentCasing::KebabCase),
        _ => None,
    }
}

pub(super) fn event_name_casing_from_option(
    value: &str,
) -> Option<vize_linter::rules::script::EventNameCasing> {
    match value {
        "lowercase" => Some(vize_linter::rules::script::EventNameCasing::Lowercase),
        "camelCase" => Some(vize_linter::rules::script::EventNameCasing::CamelCase),
        "kebab-case" => Some(vize_linter::rules::script::EventNameCasing::KebabCase),
        _ => None,
    }
}

fn no_mutating_props_from_option(
    options: NoMutatingPropsOptionsNapi,
) -> vize_linter::rules::NoMutatingPropsOptions {
    vize_linter::rules::NoMutatingPropsOptions {
        shallow_only: options.shallow_only.unwrap_or(false),
    }
}

fn sfc_element_order_from_option(
    options: SfcElementOrderOptionsNapi,
) -> vize_linter::rules::SfcElementOrderOptions {
    let Some(order) = options.order else {
        return vize_linter::rules::SfcElementOrderOptions::default();
    };
    vize_linter::rules::SfcElementOrderOptions {
        order: order
            .into_iter()
            .filter_map(sfc_element_order_group_from_value)
            .collect(),
    }
}

fn sfc_element_order_group_from_value(
    value: serde_json::Value,
) -> Option<vize_linter::rules::SfcElementOrderGroup> {
    if let Some(selector) = value.as_str() {
        return Some(vize_linter::rules::SfcElementOrderGroup::new(vec![
            selector.into(),
        ]));
    }

    let selectors = value
        .as_array()?
        .iter()
        .filter_map(|value| value.as_str().map(Into::into))
        .collect::<Vec<_>>();
    (!selectors.is_empty()).then(|| vize_linter::rules::SfcElementOrderGroup::new(selectors))
}

fn html_self_closing_from_option(
    options: HtmlSelfClosingOptionsNapi,
) -> vize_linter::rules::HtmlSelfClosingOptions {
    let mut resolved = vize_linter::rules::HtmlSelfClosingOptions::default();
    if let Some(html) = options.html {
        if let Some(style) = html.r#void.as_deref().and_then(html_self_closing_style) {
            resolved.html.void = style;
        }
        if let Some(style) = html.normal.as_deref().and_then(html_self_closing_style) {
            resolved.html.normal = style;
        }
        if let Some(style) = html.component.as_deref().and_then(html_self_closing_style) {
            resolved.html.component = style;
        }
    }
    if let Some(style) = options.svg.as_deref().and_then(html_self_closing_style) {
        resolved.svg = style;
    }
    if let Some(style) = options.math.as_deref().and_then(html_self_closing_style) {
        resolved.math = style;
    }
    resolved
}

fn html_self_closing_style(value: &str) -> Option<vize_linter::rules::HtmlSelfClosingStyle> {
    match value {
        "always" => Some(vize_linter::rules::HtmlSelfClosingStyle::Always),
        "never" => Some(vize_linter::rules::HtmlSelfClosingStyle::Never),
        "any" => Some(vize_linter::rules::HtmlSelfClosingStyle::Any),
        _ => None,
    }
}

fn v_on_event_hyphenation_style(
    value: &str,
) -> Option<vize_linter::rules::VOnEventHyphenationStyle> {
    match value {
        "always" => Some(vize_linter::rules::VOnEventHyphenationStyle::Always),
        "never" => Some(vize_linter::rules::VOnEventHyphenationStyle::Never),
        _ => None,
    }
}

fn attribute_hyphenation_style(value: &str) -> Option<vize_linter::rules::HyphenationStyle> {
    match value {
        "always" => Some(vize_linter::rules::HyphenationStyle::Always),
        "never" => Some(vize_linter::rules::HyphenationStyle::Never),
        _ => None,
    }
}
