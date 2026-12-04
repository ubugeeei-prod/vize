//! Genuine linked-name queries share the existing snapshot and publication owner.
//! The optional navigation endpoints reuse the unchanged refusal vocabulary.

use super::MaestroServer;
use crate::source_project::{SnapshotRefusal, navigation::NavigationRefusal};
use tower_lsp::{
    jsonrpc::{Error, ErrorCode, Result},
    lsp_types::{LinkedEditingRangeParams, LinkedEditingRanges},
};

impl MaestroServer {
    pub(crate) fn native_navigation_project(
        &self,
    ) -> Result<&crate::source_project::navigation::NativeNavigationProject<'static>> {
        self.navigation.as_deref().ok_or_else(|| {
            #[cfg(feature = "native")]
            if self.state.project_context_retired() {
                return query_error(NavigationRefusal::Host(SnapshotRefusal::Superseded));
            }
            Error::internal_error()
        })
    }

    pub(super) async fn native_linked_editing(
        &self,
        params: &LinkedEditingRangeParams,
        ticket: super::NativeLinkedNamesTicket,
    ) -> Result<Option<LinkedEditingRanges>> {
        let request = &params.text_document_position_params;
        self.native_navigation_project()?
            .linked_editing_configured(&request.text_document.uri, request.position, ticket)
            .await
            .map_err(query_error)
    }
}

pub(super) fn query_error(refusal: NavigationRefusal) -> Error {
    let (code, message) = match refusal {
        NavigationRefusal::Host(SnapshotRefusal::Cancelled) => {
            (ErrorCode::RequestCancelled, "Native query cancelled")
        }
        NavigationRefusal::Host(SnapshotRefusal::Superseded) => {
            (ErrorCode::ContentModified, "Native source superseded")
        }
        NavigationRefusal::Host(_) => (ErrorCode::InvalidParams, "Native document unavailable"),
        NavigationRefusal::Position => (ErrorCode::InvalidParams, "Invalid native UTF-16 position"),
        NavigationRefusal::Language => (
            ErrorCode::ServerError(-32001),
            "Native navigation language unsupported",
        ),
        NavigationRefusal::Syntax => (
            ErrorCode::ServerError(-32002),
            "Native original Program refused",
        ),
        NavigationRefusal::Producer(_) => (
            ErrorCode::ServerError(-32003),
            "Native File observation refused",
        ),
        NavigationRefusal::Projection => (
            ErrorCode::ServerError(-32004),
            "Native original span projection refused",
        ),
        NavigationRefusal::Query(_)
        | NavigationRefusal::NativeQuery(_)
        | NavigationRefusal::TemplateQuery(_) => (
            ErrorCode::ServerError(-32005),
            "Native File position refused",
        ),
        NavigationRefusal::Busy => (
            ErrorCode::ServerError(-32006),
            "Native navigation request queue full",
        ),
        NavigationRefusal::Capacity => (
            ErrorCode::ServerError(-32007),
            "Native navigation worker capacity reached",
        ),
        NavigationRefusal::ConfigurationChanged => (
            ErrorCode::ContentModified,
            "Native Vue configuration superseded",
        ),
        NavigationRefusal::NamesRouteChanged => (ErrorCode::ContentModified, "Content modified"),
        NavigationRefusal::Configuration => (
            ErrorCode::ServerError(-32009),
            "Native Vue configuration unavailable or unsupported",
        ),
        NavigationRefusal::SfcProducer(_) => (
            ErrorCode::ServerError(-32010),
            "Native original SFC observation refused",
        ),
        NavigationRefusal::SelectedSfcProducer(_) => (
            ErrorCode::ServerError(-32011),
            "Native original selected SFC observation refused",
        ),
        NavigationRefusal::TemplateNamesProducer
        | NavigationRefusal::TemplateFrameNames(_)
        | NavigationRefusal::ElementNames(_) => (
            ErrorCode::ServerError(-32012),
            "Native original template names refused",
        ),
        NavigationRefusal::WorkerUnavailable => (
            ErrorCode::ServerError(-32008),
            "Native navigation worker unavailable",
        ),
    };
    let mut error = Error::new(code);
    error.message = message.into();
    error
}

#[cfg(test)]
mod tests;
