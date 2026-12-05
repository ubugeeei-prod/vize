//! Linux CPU attribution only. Preserve /proc resource counters before reaping.
//! See proc_pid_stat(5), fields14..17, and wait(2)'s zombie resource lifetime.
#![forbid(unsafe_code)]
use std::{
    env, fs, io,
    path::Path,
    process::Command,
    thread,
    time::{Duration, Instant},
};

fn state(stat: &str) -> io::Result<&str> {
    stat.rsplit_once(')')
        .and_then(|(_, rest)| rest.split_whitespace().next())
        .ok_or_else(|| io::Error::other("malformed process stat"))
}

fn run() -> io::Result<i32> {
    let args: Vec<_> = env::args_os().skip(1).collect();
    if args.len() == 1 && args[0] == "--version" {
        println!("vize process-resource-supervisor 1");
        return Ok(0);
    }
    if !cfg!(target_os = "linux") || args.len() < 2 {
        return Err(io::Error::other(
            "Linux required: supervisor PROFILE_DIRECTORY EXECUTABLE [ARGS]",
        ));
    }
    let output = Path::new(&args[0]);
    fs::create_dir(output)?; // Never replace any previous observation.
    let start = Instant::now();
    let mut child = Command::new(&args[1]).args(&args[2..]).spawn()?;
    let pid = child.id();
    let proc = format!("/proc/{pid}");
    let observation = (|| -> io::Result<String> {
        loop {
            let stat = fs::read_to_string(format!("{proc}/stat"))?;
            if state(&stat)? == "Z" {
                // Wait for the other threads to finish contributing their CPU.
                let tasks =
                    fs::read_dir(format!("{proc}/task"))?.collect::<io::Result<Vec<_>>>()?;
                if tasks.len() == 1 {
                    let final_stat = fs::read_to_string(format!("{proc}/stat"))?;
                    if state(&final_stat)? == "Z" {
                        return Ok(final_stat);
                    }
                }
            }
            if start.elapsed() > Duration::from_secs(600) {
                return Err(io::Error::other("process observation exceeded600 seconds"));
            }
            thread::sleep(Duration::from_millis(1));
        }
    })();
    let stat = match observation {
        Ok(stat) => stat,
        Err(error) => {
            let _ = child.kill();
            let _ = child.wait();
            fs::write(output.join("observer-error.txt"), error.to_string())?;
            return Err(error);
        }
    };
    // Save the original bytes while the process is still waitable.
    let written = fs::write(output.join("final-proc-stat.txt"), &stat);
    let observed_ns = start.elapsed().as_nanos();
    let status = child.wait()?;
    written?;
    let code = status.code().unwrap_or(125);
    fs::write(
        output.join("supervisor.json"),
        format!(
            "{{\"version\":1,\"pid\":{pid},\"state\":\"Z\",\"remainingTasks\":1,\"exitCode\":{code},\"observedNanoseconds\":{observed_ns},\"pollNanoseconds\":1000000}}\n"
        ),
    )?;
    Ok(code)
}

fn main() {
    match run() {
        Ok(code) => std::process::exit(code),
        Err(error) => {
            eprintln!("process resource observer failed: {error}");
            std::process::exit(125);
        }
    }
}
