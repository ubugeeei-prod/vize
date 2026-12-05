//! Independent read-only birth/state checks; no cleanup receipt grants credit.
use super::*;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Identity {
    pub pid: u32,
    start: u64,
}

pub(super) fn parse(bytes: &[u8]) -> io::Result<(Identity, char)> {
    let invalid = || io::Error::other("invalid synthetic process identity");
    let pid = std::str::from_utf8(
        bytes
            .split(|byte| *byte == b' ')
            .next()
            .ok_or_else(invalid)?,
    )
    .map_err(io::Error::other)?
    .parse()
    .map_err(io::Error::other)?;
    let tail = bytes
        .rsplit(|byte| *byte == b')')
        .next()
        .ok_or_else(invalid)?;
    let fields = std::str::from_utf8(tail)
        .map_err(io::Error::other)?
        .split_whitespace()
        .collect::<Vec<_>>();
    let start = fields
        .get(19)
        .ok_or_else(invalid)?
        .parse()
        .map_err(io::Error::other)?;
    let state = fields
        .first()
        .and_then(|value| value.chars().next())
        .ok_or_else(invalid)?;
    Ok((Identity { pid, start }, state))
}

fn read(pid: u32) -> io::Result<Option<Vec<u8>>> {
    match fs::read(format!("/proc/{pid}/stat")) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error)
            if error.kind() == io::ErrorKind::NotFound
                || error.raw_os_error() == Some(libc::ESRCH) =>
        {
            Ok(None)
        }
        Err(error) => Err(error),
    }
}

pub(super) fn current(pid: u32) -> io::Result<Option<(Identity, char)>> {
    read(pid)?.map(|bytes| parse(&bytes)).transpose()
}

pub(super) fn live_writer(pid: u32, parent: u32) -> io::Result<Option<Identity>> {
    let Some(bytes) = read(pid)? else {
        return Ok(None);
    };
    let (identity, state) = parse(&bytes)?;
    let tail = bytes.rsplit(|byte| *byte == b')').next().unwrap();
    let fields = std::str::from_utf8(tail)
        .map_err(io::Error::other)?
        .split_whitespace()
        .collect::<Vec<_>>();
    if identity.pid != pid
        || fields.get(1).and_then(|value| value.parse::<u32>().ok()) != Some(parent)
        || fields.get(3).and_then(|value| value.parse::<u32>().ok()) != Some(pid)
    {
        return Err(io::Error::other(
            "synthetic writer is not the owned direct session leader",
        ));
    }
    Ok((!matches!(state, 'Z' | 'X')).then_some(identity))
}

pub(super) fn retired(identity: Identity, deadline: Instant) -> io::Result<()> {
    loop {
        match current(identity.pid)? {
            None => return Ok(()),
            Some((actual, state)) if actual != identity || matches!(state, 'Z' | 'X') => {
                return Ok(());
            }
            _ => {}
        }
        if Instant::now() >= deadline {
            return Err(io::Error::new(
                io::ErrorKind::TimedOut,
                "synthetic descendant remains alive",
            ));
        }
        thread::sleep(Duration::from_millis(5));
    }
}
