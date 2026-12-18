//! New native hosts separate the logical project id from its lifetime handle.
//!
//! TypeScript 7.1.1-rc's public proto.generated.d.ts requires the numeric
//! `ProjectResponse.handle` in GetSourceFileParams and compiler-kind requests.
//! Corsa can learn the handle from updateSnapshot and send it for us.
//! Confirm the project descriptor in the same snapshot before using the
//! RC diagnostics ABI, including on hosts that first reject a logical ID.

use super::{
    ApiClient, CorsaError, Failure, ManagedSnapshot, ProjectResponse, Value, block_on, cstr, json,
};
use corsa::api::EncodedPayload;

const HANDLE_REFUSAL: &str = "api: invalid request: failed to unmarshal *api.GetSourceFileParams: json: cannot unmarshal JSON string into Go project.Handle within \"/project\"";
// Both complete error forms have been observed from the public native SDK.
const HANDLE_REFUSAL_ALTERNATE: &str = "api: invalid request: failed to unmarshal *api.GetSourceFileParams: json: unable to unmarshal JSON string into Go project.Handle within \"/project\"";

#[cfg(all(test, unix))]
mod native_tests;
#[cfg(test)]
mod root_text_tests;
#[cfg(all(test, unix))]
mod wire_tests;

pub(super) fn read_source(
    client: &ApiClient,
    snapshot: &ManagedSnapshot,
    project: &ProjectResponse,
    name: &str,
    project_wire: &mut Value,
) -> Result<Option<EncodedPayload>, Failure> {
    let request = |wire: &Value| json!({"snapshot":snapshot.handle,"project":wire,"file":name});
    let result = block_on(client.raw_binary_request("getSourceFile", request(project_wire)));
    match result {
        // With a cached handle there is no refusal. A valid RC source
        // packet identifies the protocol, but does not prove ownership.
        Ok(Some(encoded))
            if project_wire.is_string()
                && super::decode_lifetime_project_snapshot_text(&encoded, name).is_ok() =>
        {
            *project_wire = resolve_lifetime(client, snapshot, project, name)?;
            Ok(Some(encoded))
        }
        Err(CorsaError::Rpc(error))
            if project_wire.is_string()
                && error.code == -32603
                && matches!(
                    error.message.as_str(),
                    HANDLE_REFUSAL | HANDLE_REFUSAL_ALTERNATE
                ) =>
        {
            *project_wire = resolve_lifetime(client, snapshot, project, name)?;
            super::checkpoint()?;
            block_on(client.raw_binary_request("getSourceFile", request(project_wire)))
                .map_err(|error| super::classify("getSourceFile", error))
        }
        result => result.map_err(|error| super::classify("getSourceFile", error)),
    }
}

fn resolve_lifetime(
    client: &ApiClient,
    snapshot: &ManagedSnapshot,
    project: &ProjectResponse,
    name: &str,
) -> Result<Value, Failure> {
    super::checkpoint()?;
    let response = block_on(client.raw_json_request(
        "getDefaultProjectForFile",
        json!({"snapshot":snapshot.handle,"file":name}),
    ))
    .map_err(|error| super::classify("getDefaultProjectForFile", error))?;
    lifetime_handle(project, response)
}

fn lifetime_handle(project: &ProjectResponse, response: Value) -> Result<Value, Failure> {
    let handle = response
        .get("handle")
        .and_then(Value::as_u64)
        .filter(|id| *id > 0);
    let observed: ProjectResponse = serde_json::from_value(response).map_err(|error| {
        Failure::Failed(cstr!(
            "Malformed native project lifetime descriptor: {error}"
        ))
    })?;
    // Never borrow another project's handle, even if the config path agrees.
    // The SDK-decoded id, options and root files must all match this lease.
    if &observed != project {
        return Err(Failure::Failed(cstr!(
            "Native project lifetime descriptor changed ownership"
        )));
    }
    handle.map(Value::from).ok_or_else(|| {
        Failure::Failed(cstr!(
            "Native project lifetime descriptor has no positive integer handle"
        ))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lifetime_handle_requires_the_complete_owned_descriptor_and_unsigned_handle() {
        let original = json!({"id":"p","configFileName":"/w/tsconfig.json", "compilerOptions":{"strict":true},"rootFiles":["/w/a.ts"]});
        let project: ProjectResponse = serde_json::from_value(original.clone()).unwrap();
        let mut current = original.clone();
        current["handle"] = json!(41);
        assert_eq!(
            lifetime_handle(&project, current.clone()).ok(),
            Some(json!(41))
        );
        for handle in [Value::Null, json!(0), json!(-1), json!(1.5), json!("41")] {
            let mut invalid = current.clone();
            invalid["handle"] = handle;
            assert!(lifetime_handle(&project, invalid).is_err());
        }
        for (field, foreign) in [
            ("id", json!("other")),
            ("configFileName", json!("/w/other.json")),
            ("compilerOptions", json!({"strict":false})),
            ("rootFiles", json!(["/w/other.ts"])),
        ] {
            let mut invalid = current.clone();
            invalid[field] = foreign;
            assert!(lifetime_handle(&project, invalid).is_err());
        }
        assert!(lifetime_handle(&project, original).is_err());
    }
}
