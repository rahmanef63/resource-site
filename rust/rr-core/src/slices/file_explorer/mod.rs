//! Read-only virtual file explorer pilot. No access to the host filesystem.
mod model;
mod service;

pub use model::{Entry, EntryKind, ExplorerError, Listing};
pub use service::FileExplorer;

#[cfg(test)]
mod tests;
