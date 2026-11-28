use super::model::{Entry, EntryKind, ExplorerError, Listing};
use std::collections::BTreeMap;

/// An isolated virtual tree. Populate from trusted application data; no host FS calls.
#[derive(Debug, Clone)]
pub struct FileExplorer {
    nodes: BTreeMap<String, (EntryKind, u64)>,
}

impl Default for FileExplorer {
    fn default() -> Self {
        let mut nodes = BTreeMap::new();
        nodes.insert("/".into(), (EntryKind::Dir, 0));
        Self { nodes }
    }
}

fn validate(path: &str) -> Result<&str, ExplorerError> {
    if path == "/" {
        return Ok(path);
    }
    if !path.starts_with('/')
        || path.contains(['\\', ':'])
        || path.chars().any(char::is_control)
        || path[1..]
            .split('/')
            .any(|part| part.is_empty() || matches!(part, "." | ".."))
    {
        return Err(ExplorerError::InvalidPath);
    }
    Ok(path)
}

fn parent(path: &str) -> Option<&str> {
    if path == "/" {
        return None;
    }
    let (prefix, _) = path.rsplit_once('/')?;
    Some(if prefix.is_empty() { "/" } else { prefix })
}

impl FileExplorer {
    /// Seed metadata, not filesystem contents. Duplicate nodes cannot be replaced.
    pub fn seed(
        &mut self,
        path: &str,
        kind: EntryKind,
        size: u64,
    ) -> Result<(), ExplorerError> {
        let path = validate(path)?;
        if self.nodes.contains_key(path) {
            return Err(ExplorerError::AlreadyExists);
        }
        let parent = parent(path).ok_or(ExplorerError::InvalidPath)?;
        match self.nodes.get(parent) {
            None => return Err(ExplorerError::NotFound),
            Some((EntryKind::File, _)) => return Err(ExplorerError::NotDirectory),
            Some((EntryKind::Dir, _)) => {}
        }
        let size = if kind == EntryKind::Dir { 0 } else { size };
        self.nodes.insert(path.to_owned(), (kind, size));
        Ok(())
    }

    pub fn list(&self, path: &str) -> Result<Listing, ExplorerError> {
        let path = validate(path)?;
        match self.nodes.get(path) {
            None => return Err(ExplorerError::NotFound),
            Some((EntryKind::File, _)) => return Err(ExplorerError::NotDirectory),
            Some((EntryKind::Dir, _)) => {}
        }
        let entries = self
            .nodes
            .iter()
            .filter(|(candidate, _)| parent(candidate) == Some(path))
            .map(|(candidate, (kind, size))| Entry {
                name: candidate.rsplit('/').next().unwrap_or_default().to_owned(),
                kind: *kind,
                size: *size,
            })
            .collect();
        Ok(Listing {
            path: path.to_owned(),
            entries,
            parent: parent(path).map(str::to_owned),
        })
    }
}
