//! `vize build --declaration`, answered by the check command's declaration flow.

use vize_compiler_command::DeclarationRequest;
use vize_typechecker_command::CheckArgs;

pub(crate) fn emit(request: DeclarationRequest) {
    vize_typechecker_command::runner::run_direct(&CheckArgs {
        patterns: request.patterns,
        config: request.config,
        no_config: request.no_config,
        config_stdin: false,
        #[cfg(unix)]
        socket: None,
        tsconfig: None,
        format: "text".into(),
        show_virtual_ts: false,
        save_virtual_ts_for: Vec::new(),
        max_warnings: None,
        no_check_props: false,
        no_check_emits: false,
        no_check_template_bindings: false,
        quiet: false,
        verbose: request.verbose,
        profile: false,
        corsa_path: None,
        servers: None,
        checkers: None,
        declaration: true,
        declaration_dir: Some(request.declaration_dir),
        // The build command owns the machine-readable export for its own run;
        // the delegated declaration pass never writes one.
        profile_export: Default::default(),
    });
}
