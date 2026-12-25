use serde::Deserialize;
use serde_json::Value;
use vize_shared_lib::String;

/// Identity reported from the module actually resolved in the request's project.
/// This is not a registry-integrity or supported-version qualification.
#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ProviderIdentity {
    package: String,
    resolved_entry: String,
    reported_version: Option<Value>,
}

impl ProviderIdentity {
    pub fn package(&self) -> &str {
        &self.package
    }
    pub fn resolved_entry(&self) -> &str {
        &self.resolved_entry
    }
    pub fn reported_version(&self) -> Option<&Value> {
        self.reported_version.as_ref()
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ProviderDiagnostic {
    text: String,
    message: Option<String>,
    name: Option<String>,
    stack: Option<String>,
    fields: Value,
}

impl ProviderDiagnostic {
    pub fn text(&self) -> &str {
        &self.text
    }
    pub fn message(&self) -> Option<&str> {
        self.message.as_deref()
    }
    pub fn name(&self) -> Option<&str> {
        self.name.as_deref()
    }
    pub fn stack(&self) -> Option<&str> {
        self.stack.as_deref()
    }
    /// Provider-specific documented position/extract fields, without rebasing.
    /// Native undefined array slots and nonfinite optional values are retained
    /// as explicit `$native` tags, rather than omitted or coerced to JSON numbers.
    pub fn fields(&self) -> &Value {
        &self.fields
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct MapSource {
    raw: String,
    resolved: Option<String>,
    entrypoint: bool,
}

impl MapSource {
    pub fn raw(&self) -> &str {
        &self.raw
    }
    pub fn resolved(&self) -> Option<&str> {
        self.resolved.as_deref()
    }
    /// The actual compile argument's filename, not a whole-SFC coordinate proof.
    pub fn is_entrypoint(&self) -> bool {
        self.entrypoint
    }
}

#[derive(Debug, Deserialize, Clone, Copy, PartialEq, Eq)]
pub enum MapIssue {
    Shape,
    SourceResolution,
    EntrypointContentMismatch,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum MapAssociation {
    /// Provider returned no map, including empty output without mapped tokens.
    Absent,
    /// Raw map retained; entrypoint mappings stay block-relative and uncomposed.
    /// This checks source names/content only, not VLQ validity or mapped tokens.
    Body { sources: Vec<MapSource> },
    /// Output and raw map remain available, but no map association is granted.
    Refused { issue: MapIssue },
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct UpstreamMap {
    raw: Option<String>,
    association: MapAssociation,
}

impl UpstreamMap {
    pub fn raw(&self) -> Option<&str> {
        self.raw.as_deref()
    }
    pub fn association(&self) -> &MapAssociation {
        &self.association
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct CompiledStyle {
    css: String,
    source_map: UpstreamMap,
    reported_dependencies: Option<Vec<String>>,
}

impl CompiledStyle {
    pub fn css(&self) -> &str {
        &self.css
    }
    pub fn source_map(&self) -> &UpstreamMap {
        &self.source_map
    }
    /// Only the provider's public reported list; not complete watch coverage.
    /// Stylus has no list here because querying `deps()` performs another parse.
    pub fn reported_dependencies(&self) -> Option<&[String]> {
        self.reported_dependencies.as_deref()
    }
}

/// No output variant grants complete classes, CSS syntax or composed maps.
pub enum ProviderOutcome {
    Compiled {
        provider: ProviderIdentity,
        output: CompiledStyle,
    },
    Failed {
        provider: ProviderIdentity,
        error: ProviderDiagnostic,
    },
    Unavailable {
        packages: Vec<String>,
    },
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub(super) enum WireOutcome {
    Compiled {
        provider: ProviderIdentity,
        output: CompiledStyle,
    },
    Failed {
        provider: ProviderIdentity,
        error: ProviderDiagnostic,
    },
    Unavailable {
        packages: Vec<String>,
    },
}

impl From<WireOutcome> for ProviderOutcome {
    fn from(value: WireOutcome) -> Self {
        match value {
            WireOutcome::Compiled { provider, output } => Self::Compiled { provider, output },
            WireOutcome::Failed { provider, error } => Self::Failed { provider, error },
            WireOutcome::Unavailable { packages } => Self::Unavailable { packages },
        }
    }
}
