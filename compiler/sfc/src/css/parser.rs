//! Internal CSS compilation with LightningCSS.
//!
//! Handles parsing, minification, and printing of CSS using the LightningCSS engine.
//! This module is only available when the `native` feature is enabled.

use lightningcss::bundler::{Bundler, FileProvider};
use lightningcss::printer::PrinterOptions;
use lightningcss::stylesheet::{MinifyOptions, ParserFlags, ParserOptions, StyleSheet};
use lightningcss::targets::Targets;
use serde::Deserialize;
use serde::de::IntoDeserializer;
use serde_json::Value;
use std::path::Path;
use vize_carton::{FxHashMap, String, ToCompactString};
pub(super) mod engine_boundary;
mod nesting;
mod normalize;
mod source_map;
pub(super) use source_map::CssSourceMapInput;

/// Convert major version to LightningCSS format (major << 16)
pub(crate) fn version_to_u32(major: u32) -> u32 {
    major << 16
}

use super::CssModuleExport as VizeCssModuleExport;

/// CSS Modules compilation result
pub(crate) struct CssInternalResult {
    pub code: String,
    pub map: Option<String>,
    pub errors: Vec<String>,
    pub exports: Option<FxHashMap<String, VizeCssModuleExport>>,
}

pub(crate) struct CssAstInternalResult {
    pub ast: Option<Value>,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

pub(crate) fn parse_css_ast_internal(
    css: &str,
    filename: &str,
    custom_media: bool,
    css_modules: bool,
) -> CssAstInternalResult {
    if nesting::css_nesting_exceeds_max_depth(css) {
        return CssAstInternalResult {
            ast: None,
            errors: vec![String::from(nesting::NESTING_DEPTH_ERROR)],
            warnings: vec![],
        };
    }

    let mut flags = ParserFlags::NESTING | ParserFlags::DEEP_SELECTOR_COMBINATOR;
    if custom_media {
        flags |= ParserFlags::CUSTOM_MEDIA;
    }

    let css_modules_config = if css_modules {
        Some(lightningcss::css_modules::Config {
            pattern: lightningcss::css_modules::Pattern::default(),
            ..Default::default()
        })
    } else {
        None
    };

    let parser_options = ParserOptions {
        filename: filename.into(),
        flags,
        css_modules: css_modules_config,
        ..Default::default()
    };

    let stylesheet = match StyleSheet::parse(css, parser_options) {
        Ok(stylesheet) => stylesheet,
        Err(e) => {
            let mut message = String::from("CSS parse error: ");
            message.push_str(&e.to_compact_string());
            return CssAstInternalResult {
                ast: None,
                errors: vec![message],
                warnings: vec![],
            };
        }
    };

    match serde_json::to_value(stylesheet) {
        Ok(ast) => CssAstInternalResult {
            ast: Some(ast),
            errors: vec![],
            warnings: vec![],
        },
        Err(e) => {
            let mut message = String::from("CSS AST serialization error: ");
            use std::fmt::Write as _;
            let _ = write!(&mut message, "{e}");
            CssAstInternalResult {
                ast: None,
                errors: vec![message],
                warnings: vec![],
            }
        }
    }
}

pub(crate) fn print_css_ast_internal(
    mut ast: Value,
    minify: bool,
    targets: Targets,
) -> CssInternalResult {
    normalize::normalize_image_set_file_types(&mut ast);

    let mut stylesheet: StyleSheet = match StyleSheet::deserialize(ast.into_deserializer()) {
        Ok(stylesheet) => stylesheet,
        Err(e) => {
            let mut message = String::from("CSS AST deserialization error: ");
            use std::fmt::Write as _;
            let _ = write!(&mut message, "{e}");
            return CssInternalResult {
                map: None,
                code: String::from(""),
                errors: vec![message],
                exports: None,
            };
        }
    };

    if minify
        && let Err(e) = stylesheet.minify(lightningcss::stylesheet::MinifyOptions {
            targets,
            ..Default::default()
        })
    {
        let mut message = String::from("CSS minify error: ");
        use std::fmt::Write as _;
        let _ = write!(&mut message, "{e:?}");
        return CssInternalResult {
            map: None,
            code: String::from(""),
            errors: vec![message],
            exports: None,
        };
    }

    let printer_options = PrinterOptions {
        minify,
        targets,
        ..Default::default()
    };

    match stylesheet.print_without_source_map(printer_options) {
        Ok(result) => {
            let exports = result.exports.map(|export_map| {
                export_map
                    .into_iter()
                    .map(|(original, export)| {
                        (
                            original.to_compact_string(),
                            VizeCssModuleExport {
                                name: export.name.to_compact_string(),
                                is_referenced: export.is_referenced,
                            },
                        )
                    })
                    .collect()
            });

            CssInternalResult {
                map: None,
                code: result.code.into(),
                errors: vec![],
                exports,
            }
        }
        Err(e) => {
            let mut message = String::from("CSS print error: ");
            use std::fmt::Write as _;
            let _ = write!(&mut message, "{e:?}");
            CssInternalResult {
                map: None,
                code: String::from(""),
                errors: vec![message],
                exports: None,
            }
        }
    }
}

/// Internal CSS compilation with owned strings to avoid borrow issues
pub(crate) fn compile_css_internal(
    css: &str,
    filename: &str,
    minify: bool,
    targets: Targets,
    custom_media: bool,
    css_modules: bool,
    source_map: Option<CssSourceMapInput<'_>>,
) -> CssInternalResult {
    if nesting::css_nesting_exceeds_max_depth(css) {
        return CssInternalResult {
            map: None,
            code: css.to_compact_string(),
            errors: vec![String::from(nesting::NESTING_DEPTH_ERROR)],
            exports: None,
        };
    }

    let mut flags = ParserFlags::NESTING | ParserFlags::DEEP_SELECTOR_COMBINATOR;
    if custom_media {
        flags |= ParserFlags::CUSTOM_MEDIA;
    }

    let css_modules_config = if css_modules {
        Some(lightningcss::css_modules::Config {
            pattern: lightningcss::css_modules::Pattern::default(),
            ..Default::default()
        })
    } else {
        None
    };

    let parser_options = ParserOptions {
        filename: filename.into(),
        flags,
        css_modules: css_modules_config,
        ..Default::default()
    };

    let mut stylesheet = match StyleSheet::parse(css, parser_options) {
        Ok(ss) => ss,
        Err(e) => {
            let mut errors = Vec::with_capacity(1);
            let mut message = String::from("CSS parse error: ");
            message.push_str(&e.to_compact_string());
            errors.push(message);
            return CssInternalResult {
                map: None,
                code: css.to_compact_string(),
                errors,
                exports: None,
            };
        }
    };

    if minify
        && let Err(e) = stylesheet.minify(lightningcss::stylesheet::MinifyOptions {
            targets,
            ..Default::default()
        })
    {
        let mut errors = Vec::with_capacity(1);
        let mut message = String::from("CSS minify error: ");
        use std::fmt::Write as _;
        let _ = write!(&mut message, "{:?}", e);
        errors.push(message);
        return CssInternalResult {
            map: None,
            code: css.to_compact_string(),
            errors,
            exports: None,
        };
    }

    // The engine's embedded-map composition has separate source ownership.
    // Until that boundary is qualified, expose maps only for this actual input.
    let mut map = (source_map.is_some() && stylesheet.source_map_url(0).is_none()).then(|| {
        let mut map = parcel_sourcemap::SourceMap::new("/");
        map.add_source(filename);
        map
    });
    let printer_options = PrinterOptions {
        minify,
        targets,
        source_map: map.as_mut(),
        ..Default::default()
    };

    let printed = if printer_options.source_map.is_some() {
        stylesheet.print(printer_options)
    } else {
        stylesheet.print_without_source_map(printer_options)
    };
    match printed {
        Ok(result) => {
            let exports = result.exports.map(|export_map| {
                export_map
                    .into_iter()
                    .map(|(original, export)| {
                        (
                            original.to_compact_string(),
                            VizeCssModuleExport {
                                name: export.name.to_compact_string(),
                                is_referenced: export.is_referenced,
                            },
                        )
                    })
                    .collect()
            });

            CssInternalResult {
                map: map
                    .as_ref()
                    .and_then(|map| source_map::serialize(map, filename, css, source_map?)),
                code: result.code.into(),
                errors: vec![],
                exports,
            }
        }
        Err(e) => {
            let mut errors = Vec::with_capacity(1);
            let mut message = String::from("CSS print error: ");
            use std::fmt::Write as _;
            let _ = write!(&mut message, "{:?}", e);
            errors.push(message);
            CssInternalResult {
                map: None,
                code: css.to_compact_string(),
                errors,
                exports: None,
            }
        }
    }
}

/// Bundle a CSS file and all its @import dependencies into a single stylesheet.
pub(crate) fn bundle_css_internal(
    entry_path: &str,
    minify: bool,
    targets: Targets,
    css_modules: bool,
    custom_media: bool,
) -> CssInternalResult {
    let mut flags = ParserFlags::NESTING | ParserFlags::DEEP_SELECTOR_COMBINATOR;
    if custom_media {
        flags |= ParserFlags::CUSTOM_MEDIA;
    }

    let css_modules_config = if css_modules {
        Some(lightningcss::css_modules::Config {
            pattern: lightningcss::css_modules::Pattern::default(),
            ..Default::default()
        })
    } else {
        None
    };

    let parser_options = ParserOptions {
        flags,
        css_modules: css_modules_config,
        ..Default::default()
    };

    let fs = FileProvider::new();
    let mut bundler = Bundler::new(&fs, None, parser_options);

    let mut stylesheet = match bundler.bundle(Path::new(entry_path)) {
        Ok(ss) => ss,
        Err(e) => {
            let mut message = String::from("CSS bundle error: ");
            use std::fmt::Write as _;
            let _ = write!(&mut message, "{:?}", e);
            return CssInternalResult {
                map: None,
                code: String::from(""),
                errors: vec![message],
                exports: None,
            };
        }
    };

    if minify
        && let Err(e) = stylesheet.minify(MinifyOptions {
            targets,
            ..Default::default()
        })
    {
        let mut message = String::from("CSS minify error: ");
        use std::fmt::Write as _;
        let _ = write!(&mut message, "{:?}", e);
        return CssInternalResult {
            map: None,
            code: String::from(""),
            errors: vec![message],
            exports: None,
        };
    }

    let printer_options = PrinterOptions {
        minify,
        targets,
        ..Default::default()
    };

    match stylesheet.print_without_source_map(printer_options) {
        Ok(result) => {
            let exports = result.exports.map(|export_map| {
                export_map
                    .into_iter()
                    .map(|(original, export)| {
                        (
                            original.to_compact_string(),
                            VizeCssModuleExport {
                                name: export.name.to_compact_string(),
                                is_referenced: export.is_referenced,
                            },
                        )
                    })
                    .collect()
            });

            CssInternalResult {
                map: None,
                code: result.code.into(),
                errors: vec![],
                exports,
            }
        }
        Err(e) => {
            let mut message = String::from("CSS print error: ");
            use std::fmt::Write as _;
            let _ = write!(&mut message, "{:?}", e);
            CssInternalResult {
                map: None,
                code: String::from(""),
                errors: vec![message],
                exports: None,
            }
        }
    }
}
