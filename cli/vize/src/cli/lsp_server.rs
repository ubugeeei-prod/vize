//! The `vize-lsp` executable: the language server without the rest of the
//! CLI. It takes the arguments `vize lsp` takes, so `vize lsp <args>` and
//! `vize-lsp <args>` start the same server.

use clap::Parser;

#[derive(Parser)]
#[command(name = "vize-lsp")]
#[command(about = "Vize language server for Vue, JSX and TSX", long_about = None)]
#[command(version = vize_carton::VERSION, disable_version_flag = true)]
struct LspCli {
    /// Print version
    #[arg(short = 'v', short_alias = 'V', long, action = clap::ArgAction::Version)]
    version: (),

    #[command(flatten)]
    lsp: crate::commands::lsp::LspArgs,
}

/// The `vize-lsp` executable, serving `S`.
pub fn run_lsp_from_env<S: super::LanguageServer>() {
    crate::commands::lsp::run::<S>(LspCli::parse().lsp);
}

#[cfg(test)]
mod tests {
    use super::LspCli;
    use clap::Parser;

    #[test]
    fn takes_the_lsp_command_arguments() {
        let cli = LspCli::try_parse_from(["vize-lsp", "--port", "9257", "--debug"]).unwrap();
        assert_eq!((cli.lsp.port, cli.lsp.debug), (Some(9257), true));
        assert!(LspCli::try_parse_from(["vize-lsp", "lsp"]).is_err());
    }
}
