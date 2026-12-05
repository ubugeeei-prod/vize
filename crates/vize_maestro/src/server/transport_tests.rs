//! JSON-RPC contracts at the actual transport boundary.

use super::{build_lsp_service, with_exit_signal};
use crate::runtime::block_on;
use serde_json::json;
use tower::Service;
use tower_lsp::jsonrpc::Request;

#[test]
fn reserved_requests_return_method_not_found_and_keep_the_session_usable() {
    block_on(async {
        let (mut inner, _socket) = build_lsp_service();
        futures::future::poll_fn(|cx| inner.poll_ready(cx))
            .await
            .unwrap();
        inner
            .call(
                Request::build("initialize")
                    .id(1)
                    .params(json!({
                        "capabilities": {},
                        "initializationOptions": {"enabled": false}
                    }))
                    .finish(),
            )
            .await
            .unwrap()
            .unwrap();
        let (mut service, _exit) = with_exit_signal(inner);

        for (id, method, params) in [
            (json!(0), "$/unknownRequest", json!({})),
            (json!("request-雪"), "$/anotherRequest", json!(null)),
            (json!(3), "$/cancelRequest", json!({"id": 42})),
        ] {
            futures::future::poll_fn(|cx| service.poll_ready(cx))
                .await
                .unwrap();
            let response = service
                .call(
                    serde_json::from_value(json!({
                        "jsonrpc": "2.0", "id": id,
                        "method": method, "params": params
                    }))
                    .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(
                serde_json::to_value(response).unwrap(),
                json!({
                    "jsonrpc": "2.0", "id": id,
                    "error": {"code": -32601, "message": "Method not found"}
                })
            );
        }

        for method in ["$/unknownNotification", "$/cancelRequest"] {
            futures::future::poll_fn(|cx| service.poll_ready(cx))
                .await
                .unwrap();
            let response = service
                .call(Request::build(method).params(json!({"id": 42})).finish())
                .await
                .unwrap();
            assert_eq!(response, None);
        }

        futures::future::poll_fn(|cx| service.poll_ready(cx))
            .await
            .unwrap();
        let shutdown = service
            .call(Request::build("shutdown").id(4).finish())
            .await
            .unwrap();
        assert_eq!(
            serde_json::to_value(shutdown).unwrap(),
            json!({"jsonrpc": "2.0", "id": 4, "result": null})
        );
    });
}
