//! Ready command - Run the standard pre-publish local checks.

use clap::Args;
use std::path::PathBuf;

mod progress;
use progress::ReadyProgress;

use vize_compiler_command::{BuildArgs, OutputFormat, ScriptExtension};
use vize_linter_command::LintArgs;
use vize_shared_lib::ToCompactString;
use vize_typechecker_command::CheckArgs;

#[cfg(feature = "glyph")]
use vize_formatter_command::FmtArgs;

#[derive(Args)]
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub struct ReadyArgs {
    /// Files or directories to process.
    pub patterns: Vec<String>,

    /// Output directory for the build step.
    #[arg(short, long, default_value = "./dist")]
    pub output: PathBuf,

    /// Config file path
    #[arg(short, long)]
    pub config: Option<PathBuf>,

    /// Do not load a config file
    #[arg(long)]
    pub no_config: bool,

    /// Enable SSR mode for the build step.
    #[arg(long)]
    pub ssr: bool,

    /// Script extension handling for the build step.
    #[arg(long, value_enum, default_value = "downcompile")]
    pub script_ext: ScriptExtension,

    /// tsconfig.json path for the check step
    #[arg(long)]
    pub tsconfig: Option<PathBuf>,

    /// Disable prop type checks where supported
    #[arg(long)]
    pub no_check_props: bool,

    /// Disable emit type checks where supported
    #[arg(long)]
    pub no_check_emits: bool,

    /// Disable template binding checks where supported
    #[arg(long)]
    pub no_check_template_bindings: bool,
}

pub fn run(args: ReadyArgs) {
    if let Some(path) = args.config.as_deref()
        && !args.no_config
        && let Err(error) = vize_cli_shared::config::validate_explicit_config_path(path)
    {
        eprintln!("\x1b[31mError:\x1b[0m {}", error);
        std::process::exit(2);
    }

    let patterns = ready_patterns(&args.patterns);
    let mut progress = ReadyProgress::new();

    #[cfg(feature = "glyph")]
    progress.stage("fmt", "Format", || {
        vize_formatter_command::run(FmtArgs {
            patterns: patterns.clone(),
            check: false,
            write: true,
            config: args.config.clone(),
            no_config: args.no_config,
            config_stdin: false,
            single_quote: None,
            jsx_single_quote: None,
            quote_props: None,
            object_wrap: None,
            trailing_comma: None,
            arrow_parens: None,
            bracket_spacing: None,
            bracket_same_line: None,
            end_of_line: None,
            print_width: None,
            tab_width: None,
            use_tabs: None,
            semi: None,
            no_semi: false,
            sort_attributes: None,
            attribute_sort_order: None,
            single_attribute_per_line: None,
            vue_indent_script_and_style: None,
            max_attributes_per_line: None,
            normalize_directive_shorthands: None,
            sort_blocks: None,
            block_spacing: None,
            self_close_void_elements: None,
            normalize_css_quotes: None,
            normalize_inline_styles: None,
            normalize_v_for_parens: None,
            reindent_preprocessor_styles: None,
            preset: None,
            profile: false,
            slow_threshold: 100,
        });
    });

    progress.stage("lint", "Lint", || {
        vize_linter_command::run(LintArgs {
            patterns: patterns
                .iter()
                .map(|pattern| pattern.to_compact_string())
                .collect(),
            fix: false,
            config: args.config.clone(),
            no_config: args.no_config,
            config_stdin: false,
            format: "text".into(),
            locale: "en".into(),
            max_warnings: None,
            no_warn_ignored: false,
            no_inline_config: false,
            report_unused_disable_directives: false,
            quiet: false,
            help_level: "full".into(),
            preset: None,
            cross_file: false,
            cross_file_tree: false,
            cross_file_complexity: false,
            type_aware: false,
            strict_reactivity: false,
            profile: false,
            slow_threshold: 100,
            profile_export: Default::default(),
        })
    });

    progress.stage("check", "Type check", || {
        vize_typechecker_command::run(check_args(&args))
    });

    progress.stage("build", "Build", || {
        vize_compiler_command::run(
            BuildArgs {
                patterns,
                output: args.output,
                config: args.config,
                no_config: args.no_config,
                format: OutputFormat::Js,
                ssr: args.ssr,
                vapor: false,
                custom_renderer: false,
                custom_elements: Vec::new(),
                template_syntax: None,
                script_ext: args.script_ext,
                declaration: false,
                declaration_dir: None,
                threads: None,
                profile: false,
                slow_threshold: 100,
                continue_on_error: false,
                verbose: false,
                dump_dir: None,
                dump_after_change: false,
                davinci_inject_panic: None,
                profile_export: Default::default(),
            },
            super::build_declarations::emit,
        )
    });
    progress.finish();
}

#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
fn ready_patterns(patterns: &[String]) -> Vec<String> {
    if patterns.is_empty() {
        vec!["./**/*.vue".into()]
    } else {
        patterns.to_vec()
    }
}

fn check_args(args: &ReadyArgs) -> CheckArgs {
    CheckArgs {
        patterns: check_patterns(args),
        config: args.config.clone(),
        no_config: args.no_config,
        config_stdin: false,
        #[cfg(unix)]
        socket: None,
        tsconfig: args.tsconfig.clone(),
        format: "text".into(),
        show_virtual_ts: false,
        save_virtual_ts_for: Vec::new(),
        max_warnings: None,
        no_check_props: args.no_check_props,
        no_check_emits: args.no_check_emits,
        no_check_template_bindings: args.no_check_template_bindings,
        quiet: false,
        verbose: false,
        profile: false,
        corsa_path: None,
        servers: None,
        checkers: None,
        declaration: false,
        declaration_dir: None,
        profile_export: Default::default(),
    }
}

#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
fn check_patterns(args: &ReadyArgs) -> Vec<String> {
    if args.patterns.is_empty()
        || args.tsconfig.is_some()
        || config_declares_type_checker_tsconfig(args)
    {
        Vec::new()
    } else {
        args.patterns.clone()
    }
}

fn config_declares_type_checker_tsconfig(args: &ReadyArgs) -> bool {
    if args.no_config {
        return false;
    }

    vize_cli_shared::config::load_config_with_features_and_source(args.config.as_deref())
        .config
        .type_checker
        .tsconfig
        .is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ready_args() -> ReadyArgs {
        ReadyArgs {
            patterns: vec!["src".into()],
            output: PathBuf::from("./dist"),
            config: None,
            no_config: false,
            ssr: false,
            script_ext: ScriptExtension::Downcompile,
            tsconfig: None,
            no_check_props: false,
            no_check_emits: false,
            no_check_template_bindings: false,
        }
    }

    #[test]
    fn check_args_forward_check_options() {
        let mut args = ready_args();
        args.tsconfig = Some(PathBuf::from("tsconfig.vize.json"));
        args.no_check_props = true;
        args.no_check_emits = true;
        args.no_check_template_bindings = true;

        let check = check_args(&args);

        assert!(check.patterns.is_empty());
        assert_eq!(check.tsconfig, Some(PathBuf::from("tsconfig.vize.json")));
        assert!(check.no_check_props);
        assert!(check.no_check_emits);
        assert!(check.no_check_template_bindings);
    }

    #[test]
    fn check_uses_project_inputs_when_ready_patterns_are_defaulted() {
        let mut args = ready_args();
        args.patterns.clear();

        assert_eq!(ready_patterns(&args.patterns), vec!["./**/*.vue"]);
        assert!(check_args(&args).patterns.is_empty());
    }

    #[test]
    fn check_keeps_explicit_patterns_without_tsconfig() {
        let mut args = ready_args();
        args.no_config = true;

        assert_eq!(check_args(&args).patterns, vec!["src"]);
    }

    #[test]
    fn check_uses_project_inputs_when_config_declares_tsconfig() {
        let project = tempfile::tempdir().unwrap();
        let config_path = project.path().join("vite.config.mjs");
        std::fs::write(
            &config_path,
            r#"export default { vue: {
  "typeChecker": {
    "tsconfig": "tsconfig.vize.json"
  }
} };"#,
        )
        .unwrap();

        let mut args = ready_args();
        args.config = Some(config_path);

        assert!(check_args(&args).patterns.is_empty());
    }
}
