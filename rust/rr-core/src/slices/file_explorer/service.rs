use super::model::{Entry, EntryKind, ExplorerError, Listing};
use std::collections::BTreeMap;

/// Explicit virtual-tree bounds (RR-006). Keep I/O and memory strictly bounded.
pub const MAX_PATH_BYTES: usize = 512;
pub const MAX_PATH_DEPTH: usize = 32;
pub const MAX_NODES: usize = 4_096;
pub const MAX_LIST_ENTRIES: usize = 1_024;

/// An isolated virtual tree. Populate from trusted application data; no host FS calls.
#[derive(Debug, Clone)]
pub struct FileExplorer {
    nodes: BTreeMap<String, (EntryKind, u64)>,
    max_nodes: usize,
    max_list_entries: usize,
}

impl Default for FileExplorer {
    fn default() -> Self {
        Self::with_limits(MAX_NODES, MAX_LIST_ENTRIES)
    }
}

fn validate(path: &str) -> Result<&str, ExplorerError> {
    if path.len() > MAX_PATH_BYTES {
        return Err(ExplorerError::PathTooLong);
    }
    if path == "/" {
        return Ok(path);
    }
    if !path.starts_with('/')
        || path.contains(['\\', ':'])
        || path.chars().any(char::is_control)
    {
        return Err(ExplorerError::InvalidPath);
    }
    let mut depth = 0usize;
    for part in path[1..].split('/') {
        if part.is_empty() || matches!(part, "." | "..") {
            return Err(ExplorerError::InvalidPath);
        }
        depth += 1;
        if depth > MAX_PATH_DEPTH {
            return Err(ExplorerError::DepthLimitExceeded);
        }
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
    /// Construct a bounded virtual tree clamped within the global hard caps.
    pub fn with_limits(max_nodes: usize, max_list_entries: usize) -> Self {
        let mut nodes = BTreeMap::new();
        nodes.insert("/".into(), (EntryKind::Dir, 0));
        Self {
            nodes,
            max_nodes: max_nodes.clamp(1, MAX_NODES),
            max_list_entries: max_list_entries.clamp(1, MAX_LIST_ENTRIES),
        }
    }

    /// Total seeded nodes including the virtual root `/`.
    pub fn node_count(&self) -> usize {
        self.nodes.len()
    }

    /// Seed metadata, not filesystem contents. Duplicate nodes cannot be replaced.
    pub fn seed(&mut self, path: &str, kind: EntryKind, size: u64) -> Result<(), ExplorerError> {
        let path = validate(path)?;
        if self.nodes.contains_key(path) {
            return Err(ExplorerError::AlreadyExists);
        }
        if self.nodes.len() >= self.max_nodes {
            return Err(ExplorerError::CapacityExceeded);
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
        let mut entries = Vec::new();
        for (candidate, (kind, size)) in &self.nodes {
            if parent(candidate) != Some(path) {
                continue;
            }
            if entries.len() >= self.max_list_entries {
                return Err(ExplorerError::ListingLimitExceeded);
            }
            entries.push(Entry {
                name: candidate.rsplit('/').next().unwrap_or_default().to_owned(),
                kind: *kind,
                size: *size,
            });
        }
        Ok(Listing {
            path: path.to_owned(),
            entries,
            parent: parent(path).map(str::to_owned),
        })
    }
}
