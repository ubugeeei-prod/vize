//! Check server command - Start JSON-RPC server for type checking

use clap::Args;
use vize_typechecker_session::{CorsaServer, ServerConfig};

#[derive(Args)]
#[expect(clippy::disallowed_types, reason = "dependency API uses std String")]
pub struct CheckServerArgs {
    /// Unix socket path (if not specified, uses stdin/stdout)
    #[arg(long, short)]
    pub socket: Option<String>,

    /// Path to the Corsa executable
    #[arg(long)]
    pub corsa_path: Option<String>,

    /// Working directory
    #[arg(long)]
    pub working_dir: Option<String>,

    /// Drop an unused project session after this many seconds (`0` keeps it).
    #[arg(long, default_value_t = 60)]
    pub idle_timeout_secs: u64,
}

pub fn run(args: CheckServerArgs) {
    let config = ServerConfig {
        corsa_path: args.corsa_path.map(Into::into),
        working_dir: args.working_dir.map(Into::into),
        idle_timeout: std::time::Duration::from_secs(args.idle_timeout_secs),
    };

    let mut server = CorsaServer::with_config(config);

    if let Some(socket_path) = args.socket {
        // Unix socket mode
        eprintln!("vize check-server: Starting on Unix socket");
        eprintln!("Socket: {}", socket_path);
        eprintln!("Methods: check, session-stats, shutdown");
        eprintln!();
        eprintln!("Connect with:");
        eprintln!(
            r#"  echo '{{"jsonrpc":"2.0","id":1,"method":"check","params":{{...}}}}' | nc -U {}"#,
            socket_path
        );

        if let Err(e) = server.run_socket(&socket_path) {
            eprintln!("Server error: {}", e);
            std::process::exit(1);
        }
    } else {
        // stdio mode
        eprintln!("vize check-server: JSON-RPC server started (stdio mode)");
        eprintln!("Protocol: one JSON object per line on stdin, responses on stdout");
        eprintln!("Methods: check, session-stats, shutdown");
        eprintln!();
        eprintln!("Tip: Use --socket for Unix socket mode (faster for multiple requests)");
        eprintln!();
        eprintln!("Example request:");
        eprintln!(
            r#"  {{"jsonrpc":"2.0","id":1,"method":"check","params":{{"uri":"test.vue","content":"<script setup>...</script>"}}}}"#
        );

        if let Err(e) = server.run() {
            eprintln!("Server error: {}", e);
            std::process::exit(1);
        }
    }
}
