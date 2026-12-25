//! Overlapped content-mapper transforms. Replies go out in request order, or
//! as each one is ready when the TypeScript launcher asks for that.

use std::io::{self, BufRead, Write};
use std::sync::mpsc::{self, Sender};
use std::sync::{Mutex, PoisonError};
use std::thread;

use serde::Serialize;
use serde_json::Value;
use vize_shared_lib::cstr;

use super::mode::ProjectionMode;
use super::project::{
    CloseProjectParams, OpenProjectParams, ProjectRegistry, ProjectSettings, resolve_open_project,
};
use super::{Request, TransformParams, read_frame};

mod compact;
mod initialize;
mod jobs;
mod prefetch;
mod replies;
mod speculation;
mod transform;
mod trivia_scan;
mod type_sources;
mod wire;
use initialize::initialize;
use jobs::Jobs;
pub(super) use replies::ReplyOrder;
use replies::{WriteProgress, write_replies};
use speculation::{Claim, MAX_PROJECT_FILES, MAX_READY_BYTES};
use transform::{transform, transform_frame};
use type_sources::{SharedTypeSources, TYPE_SOURCE_MAX_AGE};
#[cfg(all(test, target_os = "linux", target_pointer_width = "64"))]
use wire::encode_frame;
#[cfg(test)]
pub(super) use wire::wire_value;
use wire::{encode_error, encode_result, readdress};

// Actions measured both closure shapes at 4,094 levels in the optimized
// ci-opt profile with 32 MiB and an independent 64 MiB output control.
// Debug v-for replay at 2,048 levels also completed with 32/64 MiB. Keep the
// measured headroom independent of a host's inherited RUST_MIN_STACK setting.
const TRANSFORM_WORKER_STACK_BYTES: usize = 64 * 1024 * 1024;

type Speculation = speculation::Speculation<ProjectSettings>;

struct TransformJob {
    seq: u64,
    id: Value,
    file_name: vize_shared_lib::String,
    content: vize_shared_lib::String,
    settings: ProjectSettings,
    diagnostic_code_selectors: bool,
}

/// Work for the transform workers.
enum Job {
    Transform(TransformJob),
    Plan(prefetch::PlanJob),
    Speculate(prefetch::SpeculativeJob),
}

/// What the reader and every worker share.
struct Pool<'a> {
    jobs: &'a Jobs<Job>,
    done: &'a Sender<(u64, Vec<u8>)>,
    speculation: &'a Speculation,
}

/// The server's state before its first request.
#[derive(Clone, Copy)]
struct Start {
    initialized: bool,
    diagnostic_code_selectors: bool,
    order: ReplyOrder,
}

/// Serve the protocol. `initialized` means the launcher already answered
/// `initialize`, so project and transform requests are accepted at once.
pub(super) fn serve<R: BufRead, W: Write + Send>(
    reader: &mut R,
    writer: &mut W,
    initialized: bool,
    diagnostic_code_selectors: bool,
    order: ReplyOrder,
) -> io::Result<()> {
    let workers = thread::available_parallelism()
        .map(std::num::NonZero::get)
        .unwrap_or(1);
    serve_with_plan(
        reader,
        writer,
        thread::Builder::new(),
        std::iter::repeat_n(TRANSFORM_WORKER_STACK_BYTES, workers),
        Start {
            initialized,
            diagnostic_code_selectors,
            order,
        },
        &Speculation::new(TYPE_SOURCE_MAX_AGE, MAX_READY_BYTES, MAX_PROJECT_FILES),
    )
    .map(|_| ())
}

/// [`serve`] from the start, with the given speculation.
#[cfg(test)]
fn serve_speculating<R: BufRead, W: Write + Send>(
    reader: &mut R,
    writer: &mut W,
    order: ReplyOrder,
    speculation: &Speculation,
) -> io::Result<()> {
    let workers = thread::available_parallelism().map_or(1, std::num::NonZero::get);
    let start = Start {
        initialized: false,
        diagnostic_code_selectors: false,
        order,
    };
    let stacks = std::iter::repeat_n(TRANSFORM_WORKER_STACK_BYTES, workers);
    serve_with_plan(
        reader,
        writer,
        thread::Builder::new(),
        stacks,
        start,
        speculation,
    )
    .map(|_| ())
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkerPoolReceipt {
    requested_workers: usize,
    effective_workers: usize,
    spawn_failure: Option<vize_shared_lib::String>,
}

fn capture_worker_pool(receipt: &WorkerPoolReceipt) -> io::Result<()> {
    let Some(path) = std::env::var_os("VIZE_CONTENT_MAPPER_WORKER_CAPTURE") else {
        return Ok(());
    };
    let file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)?;
    serde_json::to_writer(file, receipt).map_err(io::Error::other)
}

#[cfg(all(test, target_os = "linux", target_pointer_width = "64"))]
fn serve_with_worker_plan<R: BufRead, W: Write + Send>(
    reader: &mut R,
    writer: &mut W,
    writer_builder: thread::Builder,
    worker_stacks: impl ExactSizeIterator<Item = usize>,
) -> io::Result<WorkerPoolReceipt> {
    serve_with_plan(
        reader,
        writer,
        writer_builder,
        worker_stacks,
        Start {
            initialized: false,
            diagnostic_code_selectors: false,
            order: ReplyOrder::Request,
        },
        &Speculation::new(TYPE_SOURCE_MAX_AGE, MAX_READY_BYTES, MAX_PROJECT_FILES),
    )
}

fn serve_with_plan<R: BufRead, W: Write + Send>(
    reader: &mut R,
    writer: &mut W,
    writer_builder: thread::Builder,
    worker_stacks: impl ExactSizeIterator<Item = usize>,
    start: Start,
    speculation: &Speculation,
) -> io::Result<WorkerPoolReceipt> {
    let write_error = Mutex::new(None::<io::Error>);
    let progress = WriteProgress::new();
    let jobs = Jobs::<Job>::new();
    let (done_tx, done_rx) = mpsc::channel::<(u64, Vec<u8>)>();
    let type_sources = SharedTypeSources::default();
    let mut receipt = WorkerPoolReceipt {
        requested_workers: worker_stacks.len(),
        effective_workers: 0,
        spawn_failure: None,
    };
    let read_result = thread::scope(|scope| {
        let writer_error = &write_error;
        let writer_progress = &progress;
        writer_builder.spawn_scoped(scope, move || {
            if let Err(error) = write_replies(writer, done_rx, writer_progress, start.order) {
                writer_progress.fail();
                *writer_error.lock().unwrap_or_else(PoisonError::into_inner) = Some(error);
            }
        })?;
        for stack_bytes in worker_stacks {
            let jobs = &jobs;
            let done = done_tx.clone();
            let type_sources = &type_sources;
            if let Err(error) =
                thread::Builder::new()
                    .stack_size(stack_bytes)
                    .spawn_scoped(scope, move || {
                        let pool = Pool {
                            jobs,
                            done: &done,
                            speculation,
                        };
                        worker(&pool, type_sources);
                    })
            {
                receipt.spawn_failure = Some(cstr!("{error}"));
                if receipt.effective_workers > 0 {
                    break;
                }
                // Scoped threads must see EOF before their automatic join.
                // Returning early with the queue open and this sender alive
                // deadlocks both the writer and any workers already started.
                jobs.close();
                drop(done_tx);
                return Err(error);
            }
            receipt.effective_workers += 1;
        }
        let read = match std::num::NonZeroUsize::new(receipt.effective_workers) {
            None => Err(io::Error::other("content-mapper has no transform workers")),
            Some(inflight_limit) => capture_worker_pool(&receipt).and_then(|()| {
                let pool = Pool {
                    jobs: &jobs,
                    done: &done_tx,
                    speculation,
                };
                read_loop(reader, &pool, &progress, inflight_limit, start)
            }),
        };
        jobs.close();
        drop(done_tx);
        read
    });
    if let Some(error) = write_error
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .take()
    {
        return Err(error);
    }
    read_result.map(|()| receipt)
}

fn worker(pool: &Pool<'_>, type_sources: &SharedTypeSources) {
    while let Some(job) = pool.jobs.pop() {
        let sent = match job {
            Job::Transform(job) => transform(&job, pool.done, type_sources),
            Job::Plan(job) => {
                prefetch::plan(job, pool);
                Ok(())
            }
            Job::Speculate(job) => prefetch::speculate(job, pool, type_sources),
        };
        if sent.is_err() {
            break;
        }
    }
}

fn read_loop<R: BufRead>(
    reader: &mut R,
    pool: &Pool<'_>,
    progress: &WriteProgress,
    inflight_limit: std::num::NonZeroUsize,
    start: Start,
) -> io::Result<()> {
    let done = pool.done;
    let Start {
        mut initialized,
        mut diagnostic_code_selectors,
        ..
    } = start;
    let mut projects = ProjectRegistry::new(ProjectionMode::from_env());
    let mut seq = 0_u64;
    loop {
        // Admission credit returns once a reply is flushed.
        progress.wait_until(seq.saturating_sub(inflight_limit.get() as u64 - 1))?;
        let Some(body) = read_frame(reader)? else {
            break;
        };
        let request = match serde_json::from_slice::<Request>(&body) {
            Ok(request) => request,
            Err(error) => {
                let message = cstr!("Parse error: {error}");
                let frame = encode_error(&Value::Null, -32700, &message)?;
                reply(done, &mut seq, frame)?;
                continue;
            }
        };
        let id = request.id.unwrap_or(Value::Null);
        match request.method.as_str() {
            "initialize" => {
                progress.wait_until(seq)?;
                let frame = initialize(
                    id,
                    request.params,
                    &mut initialized,
                    &mut diagnostic_code_selectors,
                )?;
                reply(done, &mut seq, frame)?;
            }
            "openProject" | "closeProject" | "transform" if !initialized => {
                let frame = encode_error(&id, -32002, "Content mapper is not initialized")?;
                reply(done, &mut seq, frame)?;
            }
            "openProject" => {
                progress.wait_until(seq)?;
                let (frame, prefetch) = open_project(
                    id,
                    request.params,
                    &mut projects,
                    pool,
                    diagnostic_code_selectors,
                )?;
                reply(done, &mut seq, frame)?;
                // Workers wake only once the reply is out.
                if let Some(prefetch) = prefetch {
                    prefetch.queue(pool);
                }
            }
            "closeProject" => {
                progress.wait_until(seq)?;
                let frame = close_project(id, request.params, &mut projects, pool.speculation)?;
                reply(done, &mut seq, frame)?;
            }
            "transform" => dispatch_transform(
                id,
                request.params,
                &projects,
                pool,
                &mut seq,
                diagnostic_code_selectors,
            )?,
            _ => {
                let message = cstr!("Method not found: {}", request.method);
                let frame = encode_error(&id, -32601, &message)?;
                reply(done, &mut seq, frame)?;
            }
        }
    }
    Ok(())
}

fn reply(done: &Sender<(u64, Vec<u8>)>, seq: &mut u64, frame: Vec<u8>) -> io::Result<()> {
    done.send((*seq, frame))
        .map_err(|_| io::Error::other("content-mapper writer stopped"))?;
    *seq += 1;
    Ok(())
}

fn open_project(
    id: Value,
    params: Value,
    projects: &mut ProjectRegistry,
    pool: &Pool<'_>,
    code_selectors: bool,
) -> io::Result<(Vec<u8>, Option<prefetch::Deferred>)> {
    let params = match serde_json::from_value::<OpenProjectParams>(params) {
        Ok(params) => params,
        Err(error) => {
            let message = cstr!("Invalid openProject params: {error}");
            return Ok((encode_error(&id, -32602, &message)?, None));
        }
    };
    let handle = params.project_handle.as_str();
    let check = params.projection_mode(projects.mode()) == ProjectionMode::Check;
    let opened = prefetch::open(
        pool,
        handle,
        &params.config_file_name,
        check,
        code_selectors,
    );
    let include_walk = opened.as_ref().map(|opened| &*opened.include_walk);
    match resolve_open_project(&params, projects.mode(), include_walk) {
        Ok((settings, result)) => {
            let prefetch = opened.map(|opened| {
                prefetch::configure(pool, handle, opened.token, &settings, code_selectors)
            });
            projects.open(params.project_handle, settings);
            Ok((encode_result(&id, result)?, prefetch))
        }
        Err(error) => {
            projects.close(params.project_handle.as_str());
            pool.speculation.close(params.project_handle.as_str());
            let message = cstr!("Failed to load content mapper configuration: {error}");
            Ok((encode_error(&id, -32603, &message)?, None))
        }
    }
}

fn close_project(
    id: Value,
    params: Value,
    projects: &mut ProjectRegistry,
    speculation: &Speculation,
) -> io::Result<Vec<u8>> {
    let params = match serde_json::from_value::<CloseProjectParams>(params) {
        Ok(params) => params,
        Err(error) => {
            let message = cstr!("Invalid closeProject params: {error}");
            return encode_error(&id, -32602, &message);
        }
    };
    projects.close(params.project_handle.as_str());
    speculation.close(params.project_handle.as_str());
    encode_result(&id, Value::Null)
}

fn dispatch_transform(
    id: Value,
    params: Value,
    projects: &ProjectRegistry,
    pool: &Pool<'_>,
    seq: &mut u64,
    diagnostic_code_selectors: bool,
) -> io::Result<()> {
    let params = match serde_json::from_value::<TransformParams>(params) {
        Ok(params) => params,
        Err(error) => {
            let message = cstr!("Invalid transform params: {error}");
            return reply(pool.done, seq, encode_error(&id, -32602, &message)?);
        }
    };
    let Some(settings) = projects.settings(params.project_handle.as_str()) else {
        let message = cstr!("Unknown content mapper project: {}", params.project_handle);
        return reply(pool.done, seq, encode_error(&id, -32602, &message)?);
    };
    // Only a command-line check prefetches.
    if settings.transform_options.diagnostics_only() {
        let claim = pool.speculation.claim(
            params.project_handle.as_str(),
            params.file_name.as_str(),
            params.content.as_str(),
            diagnostic_code_selectors,
            *seq,
            &id,
        );
        match claim {
            Claim::Ready(frame) => {
                if let Some(frame) = readdress(&frame, &id) {
                    return reply(pool.done, seq, frame);
                }
            }
            Claim::Waiting => {
                *seq += 1;
                return Ok(());
            }
            Claim::Miss => {}
        }
    }
    let job = TransformJob {
        seq: *seq,
        id,
        file_name: params.file_name,
        content: params.content,
        settings: settings.clone(),
        diagnostic_code_selectors,
    };
    *seq += 1;
    pool.jobs.push(Job::Transform(job));
    Ok(())
}

#[cfg(all(test, target_os = "linux", target_pointer_width = "64"))]
mod tests;

#[cfg(test)]
mod compact_tests;

#[cfg(test)]
mod speculation_tests;

#[cfg(test)]
mod speculation_budget_tests;
