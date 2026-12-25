//! Known-call control for the diagnostic XRay runtime, never a shipping target.

use std::hint::black_box;

#[inline(never)]
#[unsafe(no_mangle)]
pub extern "C" fn xray_census_leaf(value: u64) -> u64 {
    black_box(value.wrapping_mul(31).wrapping_add(7))
}

#[inline(never)]
#[unsafe(no_mangle)]
pub extern "C" fn xray_census_parent(value: u64) -> u64 {
    black_box(xray_census_leaf(value)).wrapping_add(19)
}

fn main() {
    let mut checksum = 0_u64;
    for value in 0..10_000_u64 {
        checksum = checksum.wrapping_add(xray_census_parent(black_box(value)));
    }
    println!("{{\"expectedCallsPerFunction\":10000,\"checksum\":{checksum}}}");
}
