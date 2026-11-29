//! Source readers wait inside their original native cancellable handler.
use super::{
    Arc, Error, Generation, MaestroServer, ReadStamp, Request, Result, SharedReadiness, Url,
    context,
};
use std::future::Future;

pub(super) enum RequestStamp {
    Document(Arc<ReadStamp>),
    Workspace(Arc<WorkspaceStamp>),
}
pub(super) struct WorkspaceStamp {
    owner: SharedReadiness,
    event: Option<Arc<Generation>>,
    predecessors: Vec<Arc<Generation>>,
}
impl WorkspaceStamp {
    pub(super) fn belongs_to(&self, owner: &SharedReadiness) -> bool {
        Arc::ptr_eq(&self.owner, owner)
    }
    fn check(&self) -> Result<()> {
        let latest = self.owner.latest.lock();
        let unchanged = match (&self.event, latest.as_ref()) {
            (Some(expected), Some(actual)) => Arc::ptr_eq(expected, actual),
            (None, None) => true,
            _ => false,
        };
        unchanged.then_some(()).ok_or_else(Error::content_modified)
    }
}
impl RequestStamp {
    pub(super) fn check(&self) -> Result<()> {
        match self {
            Self::Document(stamp) => stamp.check(),
            Self::Workspace(stamp) => stamp.check(),
        }
    }
    async fn wait(&self) -> Result<()> {
        // Refuse superseded work without adding a dependency on its newer,
        // possibly unpolled writer. Every retained edge points backward.
        self.check()?;
        match self {
            Self::Document(stamp) => {
                if let Some(generation) = &stamp.generation
                    && !generation.completion.clone().await
                {
                    return Err(Error::content_modified());
                }
            }
            Self::Workspace(stamp) => {
                for predecessor in &stamp.predecessors {
                    if !predecessor.completion.clone().await {
                        return Err(Error::content_modified());
                    }
                }
            }
        }
        self.check()
    }
}
impl MaestroServer {
    pub(in crate::server) async fn prepared_request<T>(
        &self,
        operation: impl Future<Output = Result<T>>,
    ) -> Result<T> {
        let stamp = self.document_readiness.before_request().await?;
        let result = operation.await;
        if result.is_ok()
            && let Some(stamp) = stamp
        {
            stamp.check()?;
        }
        result
    }
    pub(in crate::server) async fn prepared_observation(
        &self,
        operation: impl Future<Output = ()>,
    ) {
        if self.document_readiness.before_request().await.is_ok() {
            operation.await;
        }
    }
}
impl super::Readiness {
    pub(super) async fn before_request(self: &Arc<Self>) -> Result<Option<RequestStamp>> {
        let stamp = context::request(self)?;
        if let Some(stamp) = &stamp {
            #[cfg(test)]
            self.reads.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            stamp.wait().await?;
        }
        Ok(stamp)
    }
}
pub(super) fn capture(owner: &SharedReadiness, request: &Request) -> Option<context::Scope> {
    let method = request.method();
    if request.id().is_some() && matches!(method, "workspace/symbol" | "workspace/willRenameFiles")
    {
        let current = owner.current.lock();
        return Some(context::Scope::Workspace(Arc::new(WorkspaceStamp {
            owner: owner.clone(),
            event: owner.latest.lock().clone(),
            predecessors: current.values().cloned().collect(),
        })));
    }
    let pointer = match method {
        "callHierarchy/incomingCalls" | "callHierarchy/outgoingCalls" => "/item/uri",
        "completionItem/resolve" => "/data/vizeCompletion/uri",
        "textDocument/hover"
        | "textDocument/completion"
        | "textDocument/signatureHelp"
        | "textDocument/moniker"
        | "textDocument/definition"
        | "textDocument/typeDefinition"
        | "textDocument/declaration"
        | "textDocument/implementation"
        | "textDocument/prepareCallHierarchy"
        | "textDocument/references"
        | "textDocument/documentHighlight"
        | "textDocument/documentSymbol"
        | "textDocument/codeAction"
        | "textDocument/prepareRename"
        | "textDocument/rename"
        | "textDocument/semanticTokens/full"
        | "textDocument/semanticTokens/range"
        | "textDocument/codeLens"
        | "textDocument/documentLink"
        | "textDocument/inlayHint"
        | "textDocument/documentColor"
        | "textDocument/foldingRange"
        | "textDocument/selectionRange"
        | "textDocument/linkedEditingRange"
        | "textDocument/formatting"
        | "textDocument/rangeFormatting"
        | "textDocument/onTypeFormatting"
        | "volar/client/autoInsert"
        | "vize/nativeDefinition"
        | "vize/nativeReferences"
        | "vize/nativeTemplateDefinition"
        | "vize/nativeTemplateReferences"
        | "vize/nativeDocumentHighlight"
        | "vize/nativeTemplateDocumentHighlight"
        | "vize/nativeModuleDocumentLinks" => "/textDocument/uri",
        "textDocument/didSave" if request.id().is_none() => "/textDocument/uri",
        _ => return None,
    };
    if request.id().is_none() && method != "textDocument/didSave" {
        return None;
    }
    let uri = request.params()?.pointer(pointer)?.as_str()?;
    let uri = Url::parse(uri).ok()?;
    Some(context::Scope::Read(owner.capture_read(&uri)))
}
