//! Initialization admission is independent of document preparation.
use super::super::MaestroServer;
use tower_lsp::{
    jsonrpc::Result,
    lsp_types::{InitializeParams, InitializeResult, ServerInfo},
};

impl MaestroServer {
    pub(super) async fn initialize_response(
        &self,
        params: InitializeParams,
    ) -> Result<InitializeResult> {
        self.state.record_client_capabilities(&params.capabilities);
        #[cfg(feature = "native")]
        if let Some(watchers) = &self.configuration_watchers {
            watchers.record_capabilities(&params.capabilities);
        }
        // Resolve workspace root
        let workspace_path = self.state.primary_workspace_path(&params);

        // Set workspace root for native features (Corsa, batch checker)
        #[cfg(feature = "native")]
        if let Some(ref path) = workspace_path {
            tracing::info!("Setting workspace root: {:?}", path);
            self.state.set_workspace_root(path.clone());
        }

        // Load format config from workspace root (always, regardless of feature)
        if let Some(ref path) = workspace_path {
            #[cfg(feature = "native")]
            if !self
                .state
                .load_workspace_config_async(path, params.workspace_folders.as_deref())
                .await
            {
                return Err(tower_lsp::jsonrpc::Error::internal_error());
            }
            #[cfg(not(feature = "native"))]
            self.state.load_workspace_config(path);
        }
        // Record every workspace folder so per-document features resolve their own folder's config in multi-root sessions (#3240).
        #[cfg(not(feature = "native"))]
        self.state.apply_initialize_workspace_folders(
            params.workspace_folders.as_deref(),
            workspace_path.as_deref(),
        );
        self.state
            .apply_lsp_initialization_options(params.initialization_options.as_ref());

        Ok(InitializeResult {
            capabilities: self.client_capabilities(),
            server_info: Some(ServerInfo {
                name: "vize-maestro".to_owned(),
                version: Some(vize_carton::VERSION.to_owned()),
            }),
        })
    }
}
