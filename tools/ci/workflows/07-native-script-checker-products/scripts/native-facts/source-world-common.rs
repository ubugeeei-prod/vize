//! Identical untimed source preparation/whole-row serialization for both lanes.
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::BTreeSet,
    error::Error,
    fs::{self, OpenOptions},
    io::Write,
    path::PathBuf,
    sync::Arc,
};
use vize_atelier_sfc::script::TypeSourceSnapshot;
use vize_carton::{CompactString, FxHashMap};
use vize_croquis::types::world::{ScopedTypeEvents, ScopedTypeProperties};
use vize_croquis::types::{ResolvedTypeWorld, TypeLookup};

pub type Failure = Box<dyn Error>;
pub const ROOT: &str = "/tmp/native-type-snapshot-reference";
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SourceFile {
    pub path: String,
    pub source: String,
}
#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Fixture {
    pub name: String,
    pub root: String,
    pub disk_root: String,
    pub ordinary: String,
    pub setup: String,
    pub setup_language: String,
    pub expected_root_programs: usize,
    pub files: Vec<SourceFile>,
    pub lookups: Vec<String>,
    pub properties: Vec<String>,
    pub events: Vec<String>,
    pub expected_modules: usize,
    pub expected_parsed_dependencies: usize,
    pub expected_limit_markers: usize,
}
pub fn begin(bytes: &[u8], custody: &std::path::Path) -> Result<Vec<Fixture>, Failure> {
    let fixtures: Vec<Fixture> = serde_json::from_slice(bytes)?;
    if fixtures.len() != 8 {
        return Err("all eight frozen source-world cases are mandatory".into());
    }
    let names: BTreeSet<_> = fixtures
        .iter()
        .map(|fixture| fixture.name.as_str())
        .collect();
    if names.len() != 8
        || fixtures.iter().any(|fixture| {
            fixture.name.is_empty()
                || !fixture
                    .name
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte == b'-')
        })
    {
        return Err("invalid or duplicate source-world case name".into());
    }
    fs::create_dir(ROOT)?;
    fs::create_dir(custody.with_extension("raw"))?;
    Ok(fixtures)
}
pub fn start_case(custody: &std::path::Path, fixture: &Fixture) -> Result<(), Failure> {
    fs::create_dir(custody.with_extension("raw").join(&fixture.name))?;
    checkpoint(
        custody,
        fixture,
        "00-input.json",
        &serde_json::to_value(fixture)?,
    )
}
pub fn checkpoint(
    custody: &std::path::Path,
    fixture: &Fixture,
    stage: &str,
    value: &Value,
) -> Result<(), Failure> {
    let path = custody
        .with_extension("raw")
        .join(&fixture.name)
        .join(stage);
    write_json(&path, value)
}
pub fn write_json(path: &std::path::Path, value: &Value) -> Result<(), Failure> {
    let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
    serde_json::to_writer(&mut file, value)?;
    file.write_all(b"\n")?;
    Ok(())
}
pub fn prepare(
    fixture: &Fixture,
    custody: &std::path::Path,
) -> Result<(PathBuf, TypeSourceSnapshot, Arc<str>), Failure> {
    let directory = PathBuf::from(ROOT).join(&fixture.name);
    fs::create_dir(&directory)?;
    let mut paths = BTreeSet::new();
    for file in &fixture.files {
        let relative = PathBuf::from(&file.path);
        if relative.file_name().and_then(|name| name.to_str()) != Some(file.path.as_str())
            || !paths.insert(file.path.as_str())
        {
            return Err("unexpected source fixture filename".into());
        }
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(directory.join(relative))?;
        output.write_all(file.source.as_bytes())?;
    }
    let path = directory.join("Root.vue");
    let mut output = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)?;
    output.write_all(fixture.disk_root.as_bytes())?;
    drop(output);
    let source: Arc<str> = Arc::from(fixture.root.as_str());
    let snapshot = TypeSourceSnapshot::new([(path.clone(), Arc::clone(&source))]);
    let observed = snapshot.read(&path);
    checkpoint(
        custody,
        fixture,
        "01-captured-snapshot.json",
        &json!({"rootPath":path,"capturedSource":observed.as_deref(),"sameActualSourceArc":observed.as_ref().is_some_and(|actual|Arc::ptr_eq(actual,&source)),"diskSource":fixture.disk_root}),
    )?;
    let actual = observed.ok_or("captured root source missing")?;
    if !Arc::ptr_eq(&actual, &source) || actual.as_ref() != fixture.root {
        return Err("actual overlay source custody changed".into());
    }
    Ok((path, snapshot, source))
}
fn sorted<T: core::fmt::Debug>(rows: &FxHashMap<CompactString, T>) -> Vec<Value> {
    let mut rows: Vec<_> = rows.iter().collect();
    rows.sort_by(|a, b| a.0.cmp(b.0));
    rows.into_iter()
        .map(|(name, row)| json!({"name":name,"fullRow":format!("{row:?}")}))
        .collect()
}
pub fn modules(world: &ResolvedTypeWorld) -> Vec<Value> {
    let mut rows: Vec<_> = world.modules.iter().collect();
    rows.sort_by(|a, b| a.0.cmp(b.0));
    rows.into_iter().map(|(identity,row)|{
        let mut unsupported:Vec<_>=row.unsupported_declarations.iter().collect();unsupported.sort();
        json!({"identity":identity,"complete":row.complete,"declarations":sorted(&row.declarations),"unsupportedDeclarations":unsupported,"unsupportedContracts":sorted(&row.unsupported_contracts),"imports":sorted(&row.imports),"exports":sorted(&row.exports),"starExports":format!("{:?}",row.star_exports),"directImports":sorted(&row.direct_imports)})
    }).collect()
}
pub fn lookup(world: &ResolvedTypeWorld, name: &str, result: TypeLookup) -> Value {
    let declaration = match &result {
        TypeLookup::Found(id) => world.declaration(id).map(|row| format!("{row:?}")),
        TypeLookup::Unknown(_) => None,
    };
    let unknown_contract = match &result {
        TypeLookup::Unknown(reference) => world.unknown_contract(reference),
        TypeLookup::Found(_) => None,
    };
    json!({"name":name,"fullLookup":format!("{result:?}"),"fullDeclaration":declaration,"unknownContract":unknown_contract})
}
pub fn property_result(name: &str, result: &ScopedTypeProperties) -> Value {
    let properties:Vec<_>=result.properties.iter().map(|property|json!({"name":property.name,"propType":property.prop_type,"optional":property.optional,"module":property.module})).collect();
    json!({"name":name,"fullResult":format!("{result:?}"),"result":{"properties":properties,"complete":result.complete}})
}
pub fn event_result(name: &str, result: &ScopedTypeEvents) -> Value {
    json!({"name":name,"fullResult":format!("{result:?}"),"result":{"events":result.events,"complete":result.complete}})
}
pub fn packet(
    fixture: &Fixture,
    world: &ResolvedTypeWorld,
    lookups: Vec<Value>,
    properties: Vec<Value>,
    events: Vec<Value>,
) -> Value {
    json!({"name":fixture.name,"rootSource":fixture.root,"rootModule":world.root_module,"modules":modules(world),"lookups":lookups,"properties":properties,"events":events})
}
pub fn write_custody(path: &std::path::Path, rows: &[Value]) -> Result<(), Failure> {
    write_json(
        path,
        &json!({"schema":"vize.original-type-source-custody.v1","cases":rows}),
    )
}
