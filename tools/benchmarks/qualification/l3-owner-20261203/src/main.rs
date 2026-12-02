//! Source-pinned D/S/Q requests. Runtime remains blocked by the outer launcher.

#![allow(clippy::expect_used, clippy::panic)]

#[cfg(feature = "direct")]
mod direct;
mod harness;
#[cfg(feature = "queries")]
mod query;
#[cfg(feature = "shipping")]
mod shipping;
mod validation;

use davinci_harness::{
    alloc::{CountingAllocator, mark_installed},
    instruction,
};
use harness::{ALLOCATOR, CellSpec, Mode, Packet, Runner, SCHEMA};
use serde_json::json;
use std::alloc::System;

#[cfg(all(feature = "baseline-api", feature = "candidate-api"))]
compile_error!("select exactly one source API marker");
#[cfg(not(any(feature = "baseline-api", feature = "candidate-api")))]
compile_error!("source API marker must be explicit");
#[cfg(all(
    feature = "queries",
    feature = "candidate-api",
    not(feature = "query-reference")
))]
compile_error!("candidate query recipe requires the genuine old compact oracle");

#[global_allocator]
static COUNTING_SYSTEM: CountingAllocator<System> = CountingAllocator::system();

fn cells(packet: Packet) -> Result<Vec<CellSpec>, String> {
    match packet {
        #[cfg(feature = "direct")]
        Packet::D => Ok(direct::cells()),
        #[cfg(feature = "shipping")]
        Packet::S => Ok(shipping::cells()),
        #[cfg(feature = "queries")]
        Packet::Q => Ok(query::cells()),
        _ => Err("packet absent from the exact feature recipe".to_owned()),
    }
}

fn validate(packet: Packet) -> Result<(), String> {
    // This branch precedes every performance-helper call in main. The outer
    // controller separately proves exact native/instruction-feature binaries.
    validation::reject_measurement_environment()?;
    let cases = cells(packet)?;
    let expected = match packet {
        Packet::D => 12,
        Packet::S => 20,
        Packet::Q => 50,
    };
    if cases.len() != expected {
        return Err("declared validation cell census changed".to_owned());
    }
    let mut ids = std::collections::BTreeSet::new();
    for spec in &cases {
        if spec.packet != packet || !ids.insert(spec.id.as_str()) {
            return Err("duplicate validation cell identity or foreign packet".to_owned());
        }
    }
    validation::header(packet, cases.len());
    let mut runner = validation::ValidationRunner::new(packet);
    for spec in &cases {
        match packet {
            #[cfg(feature = "direct")]
            Packet::D => direct::execute(spec, &mut runner)?,
            #[cfg(feature = "shipping")]
            Packet::S => shipping::execute(spec, &mut runner)?,
            #[cfg(feature = "queries")]
            Packet::Q => query::execute(spec, &mut runner)?,
            _ => return Err("packet absent from compiled validation recipe".to_owned()),
        }
    }
    runner.finish(&cases)
}

fn main() -> Result<(), String> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let [packet, mode] = args.as_slice() else {
        return Err("usage: probe <D|S|Q> <validate|time|observe|instruction>".to_owned());
    };
    let packet = match packet.as_str() {
        "D" => Packet::D,
        "S" => Packet::S,
        "Q" => Packet::Q,
        _ => return Err("unknown packet".to_owned()),
    };
    if mode == "validate" {
        return validate(packet);
    }
    let mode = match mode.as_str() {
        "time" => Mode::Time,
        "observe" => Mode::Observe,
        "instruction" => Mode::Instruction,
        _ => return Err("unknown mode".to_owned()),
    };
    if instruction::requested() != (mode == Mode::Instruction) {
        return Err(
            "instruction environment must be present exactly in instruction mode".to_owned(),
        );
    }
    mark_installed();
    if mode == Mode::Instruction {
        instruction::initialize();
    }
    let cases = cells(packet)?;
    let expected = match packet {
        Packet::D => 12,
        Packet::S => 20,
        Packet::Q => 50,
    };
    if cases.len() != expected {
        return Err("declared cell census changed".to_owned());
    }
    let mut ids = std::collections::BTreeSet::new();
    let mut instruction_ids = std::collections::BTreeSet::new();
    for spec in &cases {
        if spec.packet != packet
            || !ids.insert(spec.id.as_str())
            || !instruction_ids.insert(harness::instruction_id(spec))
        {
            return Err("duplicate cell/instruction identity or foreign packet".to_owned());
        }
    }
    println!(
        "{}",
        harness::canonical_json(&json!({"schema":SCHEMA,"type":"process",
        "mode":mode.name(),"allocator":ALLOCATOR,"packet":packet,
        "cells_count":cases.len(),"instrumented":mode==Mode::Instruction}))
    );
    let mut runner = Runner::new(mode);
    for spec in &cases {
        match packet {
            #[cfg(feature = "direct")]
            Packet::D => direct::execute(spec, &mut runner)?,
            #[cfg(feature = "shipping")]
            Packet::S => shipping::execute(spec, &mut runner)?,
            #[cfg(feature = "queries")]
            Packet::Q => query::execute(spec, &mut runner)?,
            _ => return Err("packet absent from compiled recipe".to_owned()),
        }
    }
    Ok(())
}
