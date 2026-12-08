//! Compiler config model.

use serde::Deserialize;

use super::vue::VueVersion;

/// Template syntax compatibility mode from `compiler.templateSyntax`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum RawTemplateSyntaxConfig {
    Standard,
    Strict,
    Quirks,
}

impl RawTemplateSyntaxConfig {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Standard => "standard",
            Self::Strict => "strict",
            Self::Quirks => "quirks",
        }
    }
}

/// Default JSX/TSX output backend from `compiler.jsxMode` (#1496).
///
/// Selects the mode applied to `.jsx`/`.tsx` components that carry no
/// `"use vue:vapor"` / `"use vue:vdom"` directive prologue. Distinct from
/// `compiler.vapor`, which only toggles Vapor for `.vue` SFCs; a project can
/// keep SFCs on VDOM while defaulting JSX to Vapor, or vice versa.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JsxMode {
    /// Virtual DOM output — the default, matching Vue's default renderer.
    #[default]
    Vdom,
    /// Vapor output.
    Vapor,
}

impl JsxMode {
    /// The canonical `compiler.jsxMode` config value for this mode.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Vdom => "vdom",
            Self::Vapor => "vapor",
        }
    }
}

/// JSX/TSX compilation semantics from `compiler.jsxCompat` (#3391).
///
/// `Babel` opts `.jsx`/`.tsx` compilation into `@vue/babel-plugin-jsx`
/// semantics for projects migrating off the babel plugin. It is orthogonal to
/// [`JsxMode`]: the plugin is vdom-era, so `babel` with `jsxMode: "vapor"` is
/// rejected with a diagnostic rather than silently ignored.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum JsxCompat {
    /// Vize's own JSX semantics — the default. Must stay the default: flipping
    /// it would silently change output for every existing project.
    #[default]
    Native,
    /// `@vue/babel-plugin-jsx` semantics.
    Babel,
}

impl JsxCompat {
    /// The canonical `compiler.jsxCompat` config value for this mode.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Native => "native",
            Self::Babel => "babel",
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct RawCompilerCompatibilityConfig {
    pub(crate) vue_version: Option<VueVersion>,
    pub(crate) host_compiler: Option<bool>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct RawCompilerConfig {
    pub(crate) script: RawCompilerScriptConfig,
    /// Explicit SFC SSR mode switch from `compiler.ssr`.
    pub(crate) ssr: Option<bool>,
    /// Explicit SFC Vapor mode switch from `compiler.vapor`.
    pub(crate) vapor: Option<bool>,
    pub(crate) template_syntax: Option<RawTemplateSyntaxConfig>,
    #[serde(deserialize_with = "deserialize_whitespace")]
    pub(crate) whitespace: Option<String>,
    /// Default JSX output mode (`compiler.jsxMode`); `None` when absent, which
    /// the JSX entry points treat as VDOM.
    pub(crate) jsx_mode: Option<JsxMode>,
    /// JSX compatibility semantics (`compiler.jsxCompat`); `None` when absent,
    /// which the JSX entry points treat as `native`.
    pub(crate) jsx_compat: Option<JsxCompat>,
    /// Tag patterns that compile as custom elements instead of Vue components.
    pub(crate) custom_elements: Vec<crate::String>,
    pub(crate) compatibility: RawCompilerCompatibilityConfig,
}

/// Retain the old ignored-field behavior for every non-string JSON value.
/// RawValue validates syntax without converting numbers such as `1e400`.
fn deserialize_whitespace<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    let raw = Option::<Box<serde_json::value::RawValue>>::deserialize(deserializer)?;
    raw.filter(|value| value.get().starts_with('"'))
        .map(|value| serde_json::from_str(value.get()).map_err(serde::de::Error::custom))
        .transpose()
}

/// Reactive props destructure selection from `compiler.script.propsDestructure`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub enum CompilerPropsDestructure {
    /// Keep ordinary JavaScript destructuring semantics.
    False,
    /// Rewrite prop reads reactively (the default).
    #[default]
    True,
    /// Reject props destructuring with an authored-source diagnostic.
    Error,
}

impl<'de> Deserialize<'de> for CompilerPropsDestructure {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Visitor;
        impl serde::de::Visitor<'_> for Visitor {
            type Value = CompilerPropsDestructure;
            fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                formatter.write_str("a boolean or \"error\"")
            }
            fn visit_bool<E: serde::de::Error>(self, value: bool) -> Result<Self::Value, E> {
                Ok(if value {
                    CompilerPropsDestructure::True
                } else {
                    CompilerPropsDestructure::False
                })
            }
            fn visit_str<E: serde::de::Error>(self, value: &str) -> Result<Self::Value, E> {
                match value {
                    "error" => Ok(CompilerPropsDestructure::Error),
                    _ => Err(E::invalid_value(serde::de::Unexpected::Str(value), &self)),
                }
            }
        }
        deserializer.deserialize_any(Visitor)
    }
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct RawCompilerScriptConfig {
    pub(crate) props_destructure: Option<CompilerPropsDestructure>,
}
