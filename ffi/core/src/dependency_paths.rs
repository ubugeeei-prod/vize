//! Normalize immutable path chunks once without retaining a module graph.

#![expect(
    clippy::disallowed_types,
    reason = "call-local immutable path products"
)]

use std::sync::{Arc, Weak};

use vize_compiler_sfc::SharedDependencyPaths;
use vize_shared_lib::CompactString;

struct Chunk {
    origin: Weak<Vec<CompactString>>,
    names: Arc<Vec<CompactString>>,
}

pub(crate) struct Paths {
    chunks: Vec<Chunk>,
    owned: Vec<String>,
}

impl Paths {
    pub(crate) fn new(
        shared: SharedDependencyPaths,
        regular: Option<Vec<String>>,
        previous: Option<&Self>,
    ) -> Self {
        let (chunks, owned) = shared.into_parts();
        let chunks = chunks
            .into_iter()
            .map(|names| {
                let origin = Arc::downgrade(&names);
                if let Some(old) = previous.and_then(|old| {
                    old.chunks
                        .iter()
                        .find(|chunk| Weak::ptr_eq(&chunk.origin, &origin))
                }) {
                    return Chunk {
                        origin,
                        names: Arc::clone(&old.names),
                    };
                }
                Chunk {
                    origin,
                    names: normalize_chunk(names),
                }
            })
            .collect();
        let mut owned: Vec<String> = owned
            .into_iter()
            .map(|path| {
                vize::type_projects::plain_windows_path(&path)
                    .map_or_else(|| path.into(), Into::into)
            })
            .chain(regular.into_iter().flatten())
            .collect();
        owned.sort_unstable();
        owned.dedup();
        Self { chunks, owned }
    }

    pub(crate) fn same_names(&self, other: &Self) -> bool {
        (self.owned == other.owned
            && self.chunks.len() == other.chunks.len()
            && self
                .chunks
                .iter()
                .zip(&other.chunks)
                .all(|(left, right)| Weak::ptr_eq(&left.origin, &right.origin)))
            || self.iter().eq(other.iter())
    }

    pub(crate) fn iter(&self) -> impl Iterator<Item = &str> {
        let sources = self
            .chunks
            .iter()
            .map(|chunk| Source::Shared(chunk.names.iter()))
            .chain([Source::Owned(self.owned.iter())]);
        let mut sources: Vec<_> = sources.collect();
        let heads = sources.iter_mut().map(Iterator::next).collect();
        Merge {
            sources,
            heads,
            previous: None,
        }
    }
}

fn normalize_chunk(names: Arc<Vec<CompactString>>) -> Arc<Vec<CompactString>> {
    if !names
        .iter()
        .any(|path| vize::type_projects::plain_windows_path(path).is_some())
    {
        return names;
    }
    let mut names = Arc::try_unwrap(names).unwrap_or_else(|names| (*names).clone());
    for path in &mut names {
        if let Some(plain) = vize::type_projects::plain_windows_path(path) {
            *path = plain;
        }
    }
    names.sort_unstable();
    names.dedup();
    Arc::new(names)
}

enum Source<'a> {
    Shared(std::slice::Iter<'a, CompactString>),
    Owned(std::slice::Iter<'a, String>),
}

impl<'a> Iterator for Source<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<Self::Item> {
        match self {
            Self::Shared(names) => names.next().map(AsRef::as_ref),
            Self::Owned(names) => names.next().map(String::as_str),
        }
    }
}

struct Merge<'a> {
    sources: Vec<Source<'a>>,
    heads: Vec<Option<&'a str>>,
    previous: Option<&'a str>,
}

impl<'a> Iterator for Merge<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            let (index, name) = self
                .heads
                .iter()
                .enumerate()
                .filter_map(|(index, name)| Some((index, (*name)?)))
                .min_by_key(|(_, name)| *name)?;
            *self.heads.get_mut(index)? = self.sources.get_mut(index)?.next();
            if self.previous != Some(name) {
                self.previous = Some(name);
                return Some(name);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::{Arc, Chunk, Paths};

    fn paths(chunks: &[&[&str]], owned: &[&str]) -> Paths {
        Paths {
            chunks: chunks
                .iter()
                .map(|names| {
                    let names = Arc::new(names.iter().copied().map(Into::into).collect());
                    Chunk {
                        origin: Arc::downgrade(&names),
                        names,
                    }
                })
                .collect(),
            owned: owned.iter().copied().map(Into::into).collect(),
        }
    }

    #[test]
    fn equality_checks_all_names_even_when_chunks_and_lengths_match() {
        let original = paths(&[&["/a.ts", "/c.ts"]], &["/config.json"]);
        let same = paths(&[&["/a.ts"], &["/c.ts", "/config.json"]], &[]);
        let changed = paths(&[&["/a.ts", "/d.ts"]], &["/config.json"]);
        assert!(original.same_names(&same));
        assert!(!original.same_names(&changed));
        assert_eq!(
            original.iter().collect::<Vec<_>>(),
            ["/a.ts", "/c.ts", "/config.json"]
        );
    }

    /// A result whose list equals the preceding one's may get the preceding
    /// array itself, so equality has to mean the same names in the same order.
    #[test]
    fn equal_lengths_with_other_names_or_order_are_not_the_same_names() {
        let original = paths(&[&["/a.ts", "/b.ts"]], &["/tsconfig.json"]);
        for other in [
            paths(&[&["/a.ts", "/x.ts"]], &["/tsconfig.json"]),
            paths(&[&["/a.ts", "/b.ts"]], &["/other.json"]),
            paths(&[&["/a.ts"]], &["/b.ts", "/tsconfig.json", "/z.ts"]),
            paths(&[&["/a.ts", "/b.ts", "/tsconfig.json"]], &[]),
        ] {
            let different = other.iter().ne(original.iter());
            assert_eq!(original.same_names(&other), !different);
            assert_eq!(other.same_names(&original), !different);
        }
        // Names split differently across chunks still list in one order.
        let regrouped = paths(&[&["/b.ts"], &["/a.ts"]], &["/tsconfig.json"]);
        assert!(original.same_names(&regrouped));
        assert_eq!(
            regrouped.iter().collect::<Vec<_>>(),
            ["/a.ts", "/b.ts", "/tsconfig.json"]
        );
    }

    #[test]
    fn normalization_and_regular_paths_match_the_existing_owned_boundary() {
        let shared = vize_compiler_sfc::SharedDependencyPaths::default();
        let paths = Paths::new(
            shared,
            Some(vec!["/z.ts".into(), "/a.ts".into(), "/z.ts".into()]),
            None,
        );
        assert_eq!(paths.iter().collect::<Vec<_>>(), ["/a.ts", "/z.ts"]);
        let empty = Paths::new(Default::default(), Some(vec![]), Some(&paths));
        assert_eq!(empty.iter().count(), 0);
        assert!(!paths.same_names(&empty));
    }

    #[test]
    fn chunk_normalization_preserves_non_windows_storage_and_windows_collisions() {
        let names = Arc::new(vec![
            r"C:\repo\types.ts".into(),
            r"\\?\C:\repo\types.ts".into(),
        ]);
        let original = Arc::clone(&names);
        let normalized = super::normalize_chunk(names);
        if cfg!(windows) {
            assert_eq!(
                normalized.as_ref(),
                &[vize_shared_lib::CompactString::from(r"C:\repo\types.ts")]
            );
            assert_eq!(
                original.len(),
                2,
                "normalization cannot mutate a shared input"
            );
        } else {
            assert!(Arc::ptr_eq(&original, &normalized));
        }
        let literal = Arc::new(vec![r"\\?\C:\repo\..\types.ts".into()]);
        assert!(Arc::ptr_eq(
            &literal,
            &super::normalize_chunk(Arc::clone(&literal))
        ));
    }

    #[test]
    fn every_chunk_uses_the_existing_mapper_even_for_foreign_and_virtual_spellings() {
        let names: Arc<Vec<vize_shared_lib::CompactString>> = Arc::new(vec![
            "/project/tsconfig.json".into(),
            "/project/link/../types.ts".into(),
            "virtual:component.vue".into(),
            r"C:\repo\types.ts".into(),
            r"\\?\C:\repo\types.ts".into(),
            "//?/D:/repo/tsconfig.json".into(),
            r"\\?\UNC\host\share\types.ts".into(),
            r"\\?\C:\repo\..\types.ts".into(),
        ]);
        let mut expected: Vec<vize_shared_lib::CompactString> = names
            .iter()
            .map(|path| {
                vize::type_projects::plain_windows_path(path).unwrap_or_else(|| path.clone())
            })
            .collect();
        expected.sort_unstable();
        expected.dedup();
        let mut source = names.as_ref().clone();
        source.sort_unstable();
        source.dedup();
        assert_eq!(super::normalize_chunk(Arc::new(source)).as_ref(), &expected);
    }
}
