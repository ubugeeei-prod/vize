//! The original linked RPC laws also run without optional navigation endpoints.
use crate::{runtime::block_on, server::MaestroServer};
use serde_json::{Value, json};
use tower::Service;
use tower_lsp::{LspService, jsonrpc::Request};

mod linked;

fn request(value: Value) -> Request {
    serde_json::from_value(value).unwrap()
}
fn send(service: &mut LspService<MaestroServer>, value: Value) -> Option<Value> {
    block_on(async {
        futures::future::poll_fn(|cx| service.poll_ready(cx))
            .await
            .unwrap();
        service
            .call(request(value))
            .await
            .unwrap()
            .map(|response| serde_json::to_value(response).unwrap())
    })
}
fn error(id: i32, code: i32, message: &str) -> Value {
    json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}})
}
