//! Project lifecycle state for the TypeScript content-mapper server.
//!
//! The merged upstream protocol (microsoft/typescript-go#4712) opens one
//! mapper project per TypeScript project before any transform: `openProject`
//! carries the tsconfig entry's mapper options and the project's effective
//! compiler options, and every `transform` then references the opened project
//! by its host-assigned handle. Invalid mapper options are reported as
//! `optionDiagnostics` addressed into the entry's options object instead of
//! failing the request, so TypeScript can surface them in the tsconfig.

use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use vize_content_mapper_typechecker::{
    ContentMapperProjectConfiguration, ContentMapperProjectContext, ContentMapperTransformOptions,
};
use vize_corsa::CorsaError;
use vize_shared_lib::{FxHashMap, String as CompactString, cstr, hash::hash_str};

use super::mode::ProjectionMode;
use vize_typechecker_input::tsconfig_inputs::{
    ProgramInputWalk, TsconfigInputCache, collect_content_mapper_ambient_declarations,
    imports_alias_vue_template_ref,
};

/// Mapper diagnostic code for an options value that is not an object.
const OPTION_CODE_NOT_AN_OBJECT: i32 = 1;
/// Mapper diagnostic code for an option Vize does not recognize.
const OPTION_CODE_UNKNOWN_OPTION: i32 = 2;
/// Mapper diagnostic code for a recognized option holding the wrong type.
const OPTION_CODE_INVALID_TYPE: i32 = 3;
/// The installed helper SDK cannot resolve its Vue peer.
const OPTION_CODE_SDK_VUE_UNRESOLVED: i32 = 4;

/// Mapper settings resolved when TypeScript opens a project.
#[derive(Clone, Debug)]
pub(super) struct ProjectSettings {
    pub transform_options: ContentMapperTransformOptions,
    pub project_context: ContentMapperProjectContext,
    /// Match TypeScript's declaration-file diagnostic policy when a packaged
    /// SFC is represented by its adjacent declaration.
    pub skip_lib_check: bool,
    /// The host emits nothing, so no comment reaches an output file.
    pub no_emit: bool,
    /// A declaration file can name the types of a JavaScript module.
    pub declares_javascript: bool,
    /// The tsconfig the host opened; imported prop types resolve through it.
    pub type_config: Option<std::path::PathBuf>,
    /// Files outside this scope do not resolve the qualified helper SDK.
    pub helper_scope: Option<super::helper_abi::HelperScope>,
}

impl ProjectSettings {
    /// The project's options with shared helpers kept only where TypeScript
    /// resolves the generated `vize/*` imports to the qualified package.
    pub fn transform_options_for(&self, file: &Path) -> ContentMapperTransformOptions {
        let key = self
            .type_config
            .as_deref()
            .filter(|_| self.declares_javascript)
            .map(|config| declaration_key(config, file));
        let options = self.transform_options.with_declaration_key(key);
        match &self.helper_scope {
            Some(scope) if !scope.admits(file) => options
                .with_external_component_attrs_module(false)
                .with_external_component_type_helpers(false)
                .with_shared_virtual_module(false),
            _ => options,
        }
    }
}

/// A key for `file` that is the same on every machine: it reads the path from
/// the tsconfig's directory, never the absolute one.
fn declaration_key(config: &Path, file: &Path) -> u32 {
    let root = config.parent().unwrap_or(Path::new(""));
    let shared = root
        .components()
        .zip(file.components())
        .take_while(|(left, right)| left == right)
        .count();
    let mut relative = CompactString::default();
    for _ in root.components().skip(shared) {
        relative.push_str("../");
    }
    for component in file.components().skip(shared) {
        relative.push_str(&component.as_os_str().to_string_lossy());
        relative.push('/');
    }
    hash_str(&relative) as u32
}

/// Open mapper projects, keyed by the host-assigned opaque handle.
#[derive(Default)]
pub(super) struct ProjectRegistry {
    projects: FxHashMap<CompactString, ProjectSettings>,
    /// The launcher's projection mode, which overrides detection.
    mode: Option<ProjectionMode>,
}

impl ProjectRegistry {
    pub fn new(mode: Option<ProjectionMode>) -> Self {
        Self {
            projects: FxHashMap::default(),
            mode,
        }
    }

    pub fn open(&mut self, handle: CompactString, settings: ProjectSettings) {
        self.projects.insert(handle, settings);
    }

    pub fn close(&mut self, handle: &str) {
        self.projects.remove(handle);
    }

    pub fn settings(&self, handle: &str) -> Option<&ProjectSettings> {
        self.projects.get(handle)
    }

    pub const fn mode(&self) -> Option<ProjectionMode> {
        self.mode
    }
}

/// The `openProject` request parameters.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OpenProjectParams {
    /// The absolute project configuration file name, or empty when none exists.
    #[serde(default)]
    pub config_file_name: CompactString,
    pub project_handle: CompactString,
    /// The mapper entry's options from the project's `contentMappers` configuration.
    #[serde(default)]
    options: Value,
    /// The project's effective compiler options.
    #[serde(default)]
    compiler_options: Value,
}

impl OpenProjectParams {
    /// The projection [`resolve_open_project`] settles on.
    pub(super) fn projection_mode(&self, explicit: Option<ProjectionMode>) -> ProjectionMode {
        ProjectionMode::resolve(
            explicit,
            self.config_file_name.as_str(),
            &self.compiler_options,
        )
    }
}

/// The `closeProject` request parameters.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct CloseProjectParams {
    pub project_handle: CompactString,
}

/// An invalid mapper option, addressed relative to the entry's options object.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OptionDiagnostic {
    path: Vec<Value>,
    message_text: CompactString,
    code: i32,
}

/// Dynamic config identity and its complete tsconfig resolution watch closure.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct OpenProjectResult {
    config_identity: CompactString,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    watched_files: Vec<CompactString>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    option_diagnostics: Vec<OptionDiagnostic>,
}

/// Resolve one `openProject` request into settings and option diagnostics.
///
/// Invalid options degrade to their defaults so the project stays usable while
/// TypeScript reports the diagnostics against the tsconfig entry.
///
/// The configuration, input, ambient-declaration, alias and helper readers
/// each walk the same tsconfig chain and package directories. One read scope
/// lets them share every file read and realpath of this request.
///
/// `include_walk` is the project's input listing when a prefetch lists it
/// too; the ambient declarations then read that one walk.
pub(super) fn resolve_open_project(
    params: &OpenProjectParams,
    explicit_mode: Option<ProjectionMode>,
    include_walk: Option<&ProgramInputWalk>,
) -> Result<(ProjectSettings, OpenProjectResult), CorsaError> {
    vize_typechecker_input::read_scope::read_scope(|| {
        resolve_in_scope(params, explicit_mode, include_walk)
    })
}

fn resolve_in_scope(
    params: &OpenProjectParams,
    explicit_mode: Option<ProjectionMode>,
    include_walk: Option<&ProgramInputWalk>,
) -> Result<(ProjectSettings, OpenProjectResult), CorsaError> {
    let empty_compiler_options = serde_json::Map::new();
    let (mut configuration, _) = ContentMapperProjectConfiguration::load_with_compiler_options(
        Path::new(params.config_file_name.as_str()),
        params
            .compiler_options
            .as_object()
            .unwrap_or(&empty_compiler_options),
    )?;
    let mut ambient_declarations = Vec::new();
    let imports_alias = (!params.config_file_name.is_empty())
        .then(|| imports_alias_vue_template_ref(Path::new(params.config_file_name.as_str())))
        .flatten();
    let imports_alias_template_ref = imports_alias
        .as_ref()
        .is_some_and(|(_, reexported)| *reexported);
    let ambient_template_ref = if params.config_file_name.is_empty() {
        false
    } else {
        let config = Path::new(params.config_file_name.as_str());
        let project_root = config.parent().unwrap_or(Path::new("."));
        let mut input_cache = TsconfigInputCache::default();
        let ambient = collect_content_mapper_ambient_declarations(
            project_root,
            config,
            include_walk,
            &mut input_cache,
        );
        ambient_declarations = ambient.files;
        ambient.declares_vue_template_ref
    };
    configuration.transform_options = configuration
        .transform_options
        .with_ambient_global_template_ref(ambient_template_ref)
        .with_imports_alias_template_ref(imports_alias_template_ref);
    let mut options_api = true;
    let mut no_unused_locals = false;
    let mut check_javascript = false;
    let mut allow_javascript = false;
    let mut diagnostics = Vec::new();
    match &params.options {
        Value::Null => {}
        Value::Object(options) => {
            for (name, value) in options {
                match name.as_str() {
                    "optionsApi" => match value {
                        Value::Bool(enabled) => options_api = *enabled,
                        _ => diagnostics.push(OptionDiagnostic {
                            path: vec![json!(name)],
                            message_text: cstr!("Option '{name}' requires a value of type boolean"),
                            code: OPTION_CODE_INVALID_TYPE,
                        }),
                    },
                    _ => diagnostics.push(OptionDiagnostic {
                        path: vec![json!(name)],
                        message_text: cstr!("Unknown option '{name}'"),
                        code: OPTION_CODE_UNKNOWN_OPTION,
                    }),
                }
            }
        }
        _ => diagnostics.push(OptionDiagnostic {
            path: Vec::new(),
            message_text: CompactString::from("Content mapper options must be an object"),
            code: OPTION_CODE_NOT_AN_OBJECT,
        }),
    }
    if let Value::Object(compiler_options) = &params.compiler_options {
        no_unused_locals = compiler_options.get("noUnusedLocals") == Some(&Value::Bool(true));
        check_javascript = compiler_options.get("checkJs") == Some(&Value::Bool(true));
        // `checkJs` admits JavaScript unless `allowJs` says otherwise.
        allow_javascript = compiler_options
            .get("allowJs")
            .and_then(Value::as_bool)
            .unwrap_or(check_javascript);
    }
    let shared_helpers = super::helper_abi::installed_helpers(
        Path::new(params.config_file_name.as_str()),
        &params.compiler_options,
    );
    if let Some(message_text) = shared_helpers.resolution_error {
        diagnostics.push(OptionDiagnostic {
            path: Vec::new(),
            message_text,
            code: OPTION_CODE_SDK_VUE_UNRESOLVED,
        });
    }
    let mut watched_files = configuration.watched_files;
    watched_files.extend(
        ambient_declarations
            .iter()
            .map(|path| CompactString::from(path.to_string_lossy().as_ref())),
    );
    watched_files.extend(shared_helpers.watched_files);
    watched_files.extend(
        imports_alias
            .iter()
            .map(|(path, _)| CompactString::from(path.to_string_lossy().as_ref())),
    );
    watched_files.sort();
    watched_files.dedup();
    let config_identity = if shared_helpers.fingerprint.is_empty() {
        configuration.config_identity
    } else {
        cstr!(
            "{}:sdk:{}",
            configuration.config_identity,
            shared_helpers.fingerprint
        )
    };
    let config_identity = cstr!(
        "{config_identity}:ambient-vue-template-ref:{}",
        u8::from(ambient_template_ref)
    );
    // Only a recognized alias extends the identity, so other projects keep it.
    let config_identity = if imports_alias_template_ref {
        cstr!("{config_identity}:imports-vue-template-ref:1")
    } else {
        config_identity
    };
    let mode = ProjectionMode::resolve(
        explicit_mode,
        params.config_file_name.as_str(),
        &params.compiler_options,
    );
    Ok((
        ProjectSettings {
            skip_lib_check: params.compiler_options.get("skipLibCheck") == Some(&Value::Bool(true)),
            no_emit: params.compiler_options.get("noEmit") == Some(&Value::Bool(true)),
            declares_javascript: allow_javascript
                && ["declaration", "composite"]
                    .iter()
                    .any(|name| params.compiler_options.get(name) == Some(&Value::Bool(true))),
            type_config: (!params.config_file_name.is_empty())
                .then(|| std::path::PathBuf::from(params.config_file_name.as_str())),
            helper_scope: shared_helpers.scope,
            project_context: configuration.project_context,
            transform_options: configuration
                .transform_options
                .with_options_api(options_api)
                .with_preserve_unused_diagnostics(no_unused_locals)
                .with_allow_javascript(allow_javascript)
                .with_check_javascript(check_javascript)
                .with_external_component_attrs_module(shared_helpers.core_types)
                .with_external_component_type_helpers(shared_helpers.core_types)
                .with_shared_virtual_module(shared_helpers.virtual_module)
                .with_diagnostics_only(mode == ProjectionMode::Check),
        },
        OpenProjectResult {
            config_identity: mode.config_identity(&config_identity),
            watched_files,
            option_diagnostics: diagnostics,
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::{Path, declaration_key};

    #[test]
    fn a_declaration_key_depends_on_the_place_in_the_project_only() {
        let key = |config: &str, file: &str| declaration_key(Path::new(config), Path::new(file));
        let button = key("/a/tsconfig.json", "/a/src/Button.vue");
        assert_eq!(button, key("/b/c/tsconfig.json", "/b/c/src/Button.vue"));
        assert_ne!(button, key("/a/tsconfig.json", "/a/lib/Button.vue"));
        assert_eq!(
            key("/a/app/tsconfig.json", "/a/ui/Button.vue"),
            key("/b/app/tsconfig.json", "/b/ui/Button.vue")
        );
        assert_ne!(
            key("/a/app/tsconfig.json", "/a/ui/Button.vue"),
            key("/a/app/tsconfig.json", "/a/app/ui/Button.vue")
        );
    }
}
