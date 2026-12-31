//! Read-only virtual file explorer pilot. No access to the host filesystem.
mod model;
mod service;

pub use model::{Entry, EntryKind, ExplorerError, Listing};
pub use service::{
    FileExplorer, MAX_LIST_ENTRIES, MAX_NODES, MAX_PATH_BYTES, MAX_PATH_DEPTH,
};

#[cfg(test)]
mod tests;
