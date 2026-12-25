//! Initialization and optional host-capability negotiation.

use std::io;

use serde_json::{Value, json};
use vize_shared_lib::cstr;

use super::super::InitializeParams;
use super::wire::{encode_error, encode_result};

pub(super) fn initialize(
    id: Value,
    params: Value,
    initialized: &mut bool,
    diagnostic_code_selectors: &mut bool,
) -> io::Result<Vec<u8>> {
    if let Some(problem) = params_problem(&params) {
        return encode_error(&id, -32602, problem);
    }
    let params = match serde_json::from_value::<InitializeParams>(params) {
        Ok(params) => params,
        Err(error) => {
            return encode_error(&id, -32602, &cstr!("Invalid initialize params: {error}"));
        }
    };
    if !params
        .position_encodings
        .iter()
        .any(|encoding| encoding == "utf-8")
    {
        return encode_error(&id, -32602, "Vize requires the utf-8 position encoding");
    }
    *initialized = true;
    *diagnostic_code_selectors = params.capabilities.diagnostic_directive_code_selectors;
    encode_result(
        &id,
        json!({"positionEncoding": "utf-8", "diagnosticSource": "vize"}),
    )
}

/// The params this server rejects, worded as the npm launcher
/// (cli/npm/vize/src/content-mapper-launch.ts) words them when it answers
/// `initialize` itself. A host then reads the same reply whether the native
/// executable or the Node launcher received the request. Params that pass
/// here always deserialize into [`InitializeParams`].
fn params_problem(params: &Value) -> Option<&'static str> {
    let Value::Object(params) = params else {
        return Some("Invalid initialize params: expected an object");
    };
    if params
        .get("locale")
        .is_some_and(|locale| !locale.is_null() && !locale.is_string())
    {
        return Some("Invalid initialize params: `locale` must be a string");
    }
    let Some(encodings) = params.get("positionEncodings") else {
        return Some("Invalid initialize params: missing field `positionEncodings`");
    };
    if !encodings
        .as_array()
        .is_some_and(|encodings| encodings.iter().all(Value::is_string))
    {
        return Some("Invalid initialize params: `positionEncodings` must be a string array");
    }
    if let Some(capabilities) = params.get("capabilities") {
        let Value::Object(capabilities) = capabilities else {
            return Some("Invalid initialize params: `capabilities` must be an object");
        };
        if capabilities
            .get("diagnosticDirectiveCodeSelectors")
            .is_some_and(|selectors| !selectors.is_boolean())
        {
            return Some(
                "Invalid initialize params: `diagnosticDirectiveCodeSelectors` must be a boolean",
            );
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::params_problem;
    use crate::commands::content_mapper::InitializeParams;

    #[test]
    fn rejected_params_use_the_launcher_wording() {
        let cases = [
            (Value::Null, "expected an object"),
            (json!([]), "expected an object"),
            (
                json!({"positionEncodings": ["utf-8"], "locale": 1}),
                "`locale` must be a string",
            ),
            (json!({}), "missing field `positionEncodings`"),
            (
                json!({"positionEncodings": null}),
                "`positionEncodings` must be a string array",
            ),
            (
                json!({"positionEncodings": ["utf-8", 8]}),
                "`positionEncodings` must be a string array",
            ),
            (
                json!({"positionEncodings": ["utf-8"], "capabilities": null}),
                "`capabilities` must be an object",
            ),
            (
                json!({
                    "positionEncodings": ["utf-8"],
                    "capabilities": {"diagnosticDirectiveCodeSelectors": 2353}
                }),
                "`diagnosticDirectiveCodeSelectors` must be a boolean",
            ),
        ];
        for (params, problem) in cases {
            let message = params_problem(&params).unwrap_or_default();
            assert_eq!(
                message.strip_prefix("Invalid initialize params: "),
                Some(problem),
                "{params}"
            );
            assert!(serde_json::from_value::<InitializeParams>(params).is_err());
        }
    }

    #[test]
    fn accepted_params_always_deserialize() {
        for params in [
            json!({"positionEncodings": []}),
            json!({"positionEncodings": ["utf-16"], "locale": null}),
            json!({"positionEncodings": ["utf-8"], "locale": "en", "capabilities": {}}),
            json!({
                "positionEncodings": ["utf-8"],
                "capabilities": {"diagnosticDirectiveCodeSelectors": true, "other": 1},
                "protocolVersion": 999
            }),
        ] {
            assert_eq!(params_problem(&params), None, "{params}");
            assert!(serde_json::from_value::<InitializeParams>(params).is_ok());
        }
    }
}
