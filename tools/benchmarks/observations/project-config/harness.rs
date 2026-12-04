use std::{
    alloc::{GlobalAlloc, Layout, System},
    hint::black_box,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
};

struct AllocationObserver;
static ENABLED: AtomicBool = AtomicBool::new(false);
static CALLS: AtomicU64 = AtomicU64::new(0);
static BYTES: AtomicU64 = AtomicU64::new(0);

unsafe impl GlobalAlloc for AllocationObserver {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if ENABLED.load(Ordering::Relaxed) {
            CALLS.fetch_add(1, Ordering::Relaxed);
            BYTES.fetch_add(layout.size() as u64, Ordering::Relaxed);
        }
        unsafe { System.alloc(layout) }
    }
    unsafe fn dealloc(&self, pointer: *mut u8, layout: Layout) {
        unsafe { System.dealloc(pointer, layout) }
    }
    unsafe fn realloc(&self, pointer: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        if ENABLED.load(Ordering::Relaxed) {
            CALLS.fetch_add(1, Ordering::Relaxed);
            BYTES.fetch_add(size as u64, Ordering::Relaxed);
        }
        unsafe { System.realloc(pointer, layout, size) }
    }
}

#[global_allocator]
static ALLOCATOR: AllocationObserver = AllocationObserver;

unsafe extern "C" {
    fn profile_start();
    fn profile_stop();
}

type Query = fn(&Path, &Path) -> Option<PathBuf>;

fn old_nearest(path: &Path, _: &Path) -> Option<PathBuf> {
    old::old_nearest(path)
}
fn new_nearest(path: &Path, _: &Path) -> Option<PathBuf> {
    new::new_nearest(path)
}
fn old_directory(path: &Path, _: &Path) -> Option<PathBuf> {
    old::old_directory(path)
}
fn new_directory(path: &Path, _: &Path) -> Option<PathBuf> {
    new::new_directory(path)
}

fn query(side: &str, kind: u8) -> Query {
    match (side, kind) {
        ("old", 0) => old_nearest,
        ("new", 0) => new_nearest,
        ("old", 1) => old::old_within,
        ("new", 1) => new::new_within,
        ("old", 2) => old_directory,
        ("new", 2) => new_directory,
        _ => panic!("unknown side or query kind"),
    }
}

fn main() {
    let args: Vec<_> = std::env::args().collect();
    let side = &args[1];
    let selected_case: usize = args[2].parse().unwrap();
    let root = PathBuf::from(&args[3]);
    let mut cases = Vec::new();
    for (name, config, depth) in [
        ("typescript", "tsconfig.json", 0),
        ("javascript", "jsconfig.json", 0),
        ("ancestor1", "tsconfig.json", 1),
        ("ancestor8", "tsconfig.json", 8),
        ("ancestor32", "tsconfig.json", 32),
    ] {
        let base = root.join(name);
        std::fs::create_dir_all(&base).unwrap();
        std::fs::write(base.join(config), "{}").unwrap();
        let mut source = base.clone();
        for _ in 0..depth {
            source.push("日本語");
        }
        std::fs::create_dir_all(&source).unwrap();
        let expected = Some(base.join(config));
        cases.push((
            name.to_owned(),
            0,
            source.join("App.vue"),
            base.clone(),
            expected.clone(),
        ));
        cases.push((
            format!("{name}-within"),
            1,
            source.join("App.vue"),
            base.clone(),
            expected.clone(),
        ));
        if depth == 0 {
            cases.push((format!("{name}-directory"), 2, source, base, expected));
        }
    }
    let absent = root.join("absent");
    std::fs::create_dir_all(absent.join("src")).unwrap();
    cases.push((
        "absent-within".into(),
        1,
        absent.join("src/App.vue"),
        absent,
        None,
    ));
    cases.push((
        "outside-boundary".into(),
        1,
        root.join("else/App.vue"),
        root.join("boundary"),
        None,
    ));
    let directory = root.join("config-directory");
    std::fs::create_dir_all(directory.join("tsconfig.json")).unwrap();
    cases.push((
        "config-directory".into(),
        2,
        directory.clone(),
        directory.clone(),
        Some(directory.join("tsconfig.json")),
    ));
    assert_eq!(cases.len(), 15);
    let (name, kind, path, boundary, expected) = &cases[selected_case];
    let query = black_box(query(side, *kind));
    let observed = query(path, boundary);
    assert_eq!(&observed, expected);
    eprintln!("QUERY-BEGIN");
    CALLS.store(0, Ordering::Relaxed);
    BYTES.store(0, Ordering::Relaxed);
    ENABLED.store(true, Ordering::SeqCst);
    unsafe {
        profile_start();
    }
    for _ in 0..256 {
        let output = black_box(query(black_box(path), black_box(boundary)));
        assert_eq!(&output, expected);
        drop(output);
    }
    unsafe {
        profile_stop();
    }
    ENABLED.store(false, Ordering::SeqCst);
    eprintln!("QUERY-END");
    print!(
        "{{\"case\":{name:?},\"side\":{side:?},\"queries\":256,\"calls\":{},\"bytes\":{},\"selected\":",
        CALLS.load(Ordering::Relaxed),
        BYTES.load(Ordering::Relaxed)
    );
    match observed {
        Some(path) => print!("{:?}", path.to_str().unwrap()),
        None => print!("null"),
    }
    println!("}}");
}
