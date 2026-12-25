//! Worker jobs behind speculative transforms (see [`super::speculation`]).

use std::panic::{AssertUnwindSafe, catch_unwind};
use std::path::{Path, PathBuf};

use serde_json::Value;
use vize_shared_lib::String as CompactString;

use super::speculation::{Batch, Ticket};
use super::type_sources::SharedTypeSources;
use super::wire::{readdress, readdressable};
use super::{Job, Pool, TransformJob, transform_frame};
use crate::commands::check::tsconfig_inputs::{ProgramInputWalk, collect_program_inputs};
use crate::commands::content_mapper::project::ProjectSettings;

/// Lists an opened project's `.vue` inputs and queues their transforms.
pub(in crate::commands::content_mapper) struct PlanJob {
    handle: CompactString,
    token: u64,
    config: PathBuf,
    include_walk: SharedWalk,
    code_selectors: bool,
}

/// Transforms one input as it is on disk.
pub(in crate::commands::content_mapper) struct SpeculativeJob {
    ticket: Ticket,
    settings: ProjectSettings,
    code_selectors: bool,
}

/// A project prefetch started: its token, and the include-root walk its
/// listing shares with the reader resolving the project.
pub(super) struct Opened {
    pub(super) token: u64,
    pub(super) include_walk: SharedWalk,
}

/// The include-root walk a plan job shares with the reader resolving its
/// project.
#[expect(
    clippy::disallowed_types,
    reason = "a queued plan job outlives the openProject request that reads the same walk"
)]
#[derive(Clone, Default)]
pub(in crate::commands::content_mapper) struct SharedWalk(std::sync::Arc<ProgramInputWalk>);

impl std::ops::Deref for SharedWalk {
    type Target = ProgramInputWalk;

    fn deref(&self) -> &ProgramInputWalk {
        &self.0
    }
}

/// Start prefetching a project a command-line check is opening, or forget
/// what an earlier open of `handle` prefetched. The inputs are listed on a
/// worker while the reader resolves the project; an editor keeps every
/// transform on the ordinary path. The listing and the reader's ambient
/// declarations walk the project's include roots once: whichever comes first
/// walks, and the other reads that walk, waiting for it if it is running.
pub(super) fn open(
    pool: &Pool<'_>,
    handle: &str,
    config: &str,
    check: bool,
    code_selectors: bool,
) -> Option<Opened> {
    let token = if check && !config.is_empty() {
        pool.speculation.open(handle, code_selectors)
    } else {
        None
    };
    let Some(token) = token else {
        pool.speculation.close(handle);
        return None;
    };
    let include_walk = SharedWalk::default();
    pool.jobs.push_background([Job::Plan(PlanJob {
        handle: handle.into(),
        token,
        config: PathBuf::from(config),
        include_walk: include_walk.clone(),
        code_selectors,
    })]);
    Some(Opened {
        token,
        include_walk,
    })
}

/// Transforms listed before their project resolved, queued once the
/// `openProject` reply is on its way.
pub(super) struct Deferred {
    handle: CompactString,
    token: u64,
    batch: Batch<ProjectSettings>,
    code_selectors: bool,
}

impl Deferred {
    pub(super) fn queue(self, pool: &Pool<'_>) {
        queue(
            pool,
            &self.handle,
            self.token,
            self.batch,
            self.code_selectors,
        );
    }
}

/// The project resolved: whatever was listed so far may be transformed.
pub(super) fn configure(
    pool: &Pool<'_>,
    handle: &str,
    token: u64,
    settings: &ProjectSettings,
    code_selectors: bool,
) -> Deferred {
    Deferred {
        handle: handle.into(),
        token,
        batch: pool.speculation.configure(handle, token, settings),
        code_selectors,
    }
}

pub(super) fn plan(job: PlanJob, pool: &Pool<'_>) {
    let files = project_vue_inputs(&job.config, &job.include_walk);
    let batch = pool.speculation.plan(&job.handle, job.token, files);
    queue(pool, &job.handle, job.token, batch, job.code_selectors);
}

fn queue(
    pool: &Pool<'_>,
    handle: &str,
    token: u64,
    batch: Batch<ProjectSettings>,
    code_selectors: bool,
) {
    let Some((settings, files)) = batch else {
        return;
    };
    pool.jobs
        .push_background(files.into_iter().map(|file_name| {
            Job::Speculate(SpeculativeJob {
                ticket: Ticket {
                    handle: handle.into(),
                    token,
                    file_name,
                },
                settings: settings.clone(),
                code_selectors,
            })
        }));
}

/// The project's `.vue` inputs, spelled under the config directory the host
/// named, as TypeScript spells root files.
fn project_vue_inputs(config: &Path, include_walk: &ProgramInputWalk) -> Vec<CompactString> {
    let host_dir = config.parent().unwrap_or(Path::new(""));
    let canonical_dir = vize_shared_lib::path::canonicalize_non_verbatim(host_dir);
    collect_program_inputs(config, include_walk)
        .into_iter()
        .filter(|path| path.extension().is_some_and(|extension| extension == "vue"))
        .filter_map(|path| {
            let spelled = path
                .strip_prefix(&canonical_dir)
                .map_or_else(|_| path.clone(), |relative| host_dir.join(relative));
            spelled.to_str().map(CompactString::from)
        })
        .collect()
}

/// Run one speculative transform, then answer every request that waited for
/// it. A failed one leaves those requests to the ordinary path.
pub(super) fn speculate(
    job: SpeculativeJob,
    pool: &Pool<'_>,
    type_sources: &SharedTypeSources,
) -> Result<(), ()> {
    let SpeculativeJob {
        ticket,
        settings,
        code_selectors,
    } = job;
    let speculation = pool.speculation;
    if !speculation.queued(&ticket) {
        return Ok(());
    }
    let Some(content) = std::fs::read(ticket.file_name.as_str())
        .ok()
        .and_then(|bytes| CompactString::from_utf8(bytes).ok())
    else {
        speculation.abandon(&ticket);
        return Ok(());
    };
    if !speculation.start(&ticket, &content) {
        return Ok(());
    }
    let transform = TransformJob {
        seq: 0,
        id: Value::Null,
        file_name: ticket.file_name.clone(),
        content,
        settings,
        diagnostic_code_selectors: code_selectors,
    };
    let sources = type_sources.acquire(transform.settings.type_config.as_deref());
    let frame = catch_unwind(AssertUnwindSafe(|| transform_frame(&transform, &sources)))
        .ok()
        .and_then(Result::ok)
        .filter(|frame| readdressable(frame));
    let (waiters, frame) = speculation.finish(&ticket, frame);
    let mut sent = Ok(());
    for waiter in waiters {
        match frame
            .as_deref()
            .and_then(|frame| readdress(frame, &waiter.id))
        {
            Some(reply) => {
                if pool.done.send((waiter.seq, reply)).is_err() {
                    sent = Err(());
                }
            }
            None => pool.jobs.push(Job::Transform(TransformJob {
                seq: waiter.seq,
                id: waiter.id,
                file_name: transform.file_name.clone(),
                content: transform.content.clone(),
                settings: transform.settings.clone(),
                diagnostic_code_selectors: code_selectors,
            })),
        }
    }
    // Release after the replies, as an ordinary transform does.
    type_sources.release();
    drop(sources);
    sent
}
