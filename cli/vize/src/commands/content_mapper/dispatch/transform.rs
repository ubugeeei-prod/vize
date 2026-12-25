//! One transform on a worker.

use std::io;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::Path;
use std::sync::mpsc::Sender;

use vize_content_mapper_typechecker::{
    ContentMapperTypeSources, generate_vue_content_mapper_transform_with_type_sources,
};
use vize_shared_lib::cstr;

use super::type_sources::SharedTypeSources;
use super::wire::{HostReads, encode_error, encode_transform};
use super::{TransformJob, compact};
use crate::commands::content_mapper::shipped_declaration::read_shipped_declaration;

/// Transform one request and send its reply.
pub(super) fn transform(
    job: &TransformJob,
    done: &Sender<(u64, Vec<u8>)>,
    type_sources: &SharedTypeSources,
) -> Result<(), ()> {
    let sources = type_sources.acquire(job.settings.type_config.as_deref());
    let bytes = match catch_unwind(AssertUnwindSafe(|| transform_frame(job, &sources))) {
        Ok(Ok(bytes)) => bytes,
        Ok(Err(error)) => encode_error(&job.id, -32603, &cstr!("{error}")).unwrap_or_default(),
        Err(_) => encode_error(&job.id, -32603, "Transform failed").unwrap_or_default(),
    };
    let sent = done.send((job.seq, bytes));
    // Release after the reply: the last holder frees the snapshot.
    type_sources.release();
    drop(sources);
    sent.map_err(drop)
}

pub(super) fn transform_frame(
    job: &TransformJob,
    sources: &ContentMapperTypeSources,
) -> io::Result<Vec<u8>> {
    let reads = HostReads {
        code_selectors: job.diagnostic_code_selectors,
        geometry_only: job.settings.transform_options.diagnostics_only(),
    };
    match read_shipped_declaration(
        Path::new(job.file_name.as_str()),
        job.settings.skip_lib_check,
    ) {
        Ok(Some(result)) => {
            return encode_transform(&job.id, &result, reads);
        }
        Ok(None) => {}
        Err(error) => {
            let message = cstr!("Cannot read shipped declaration: {error}");
            return encode_error(&job.id, -32603, &message);
        }
    }

    match generate_vue_content_mapper_transform_with_type_sources(
        Path::new(job.file_name.as_str()),
        job.content.as_str(),
        job.settings
            .transform_options_for(Path::new(job.file_name.as_str())),
        &job.settings.project_context,
        sources,
    ) {
        Ok(result) => {
            let result = compact::for_host(result.with_semantic_diagnostics(), &job.settings);
            encode_transform(&job.id, &result, reads)
        }
        Err(error) => {
            let message = cstr!("Transform failed: {error}");
            encode_error(&job.id, -32603, &message)
        }
    }
}
