#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryKind {
    Dir,
    File,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub kind: EntryKind,
    pub size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Listing {
    pub path: String,
    pub entries: Vec<Entry>,
    pub parent: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExplorerError {
    InvalidPath,
    PathTooLong,
    DepthLimitExceeded,
    NotFound,
    NotDirectory,
    AlreadyExists,
    CapacityExceeded,
    ListingLimitExceeded,
}

impl std::fmt::Display for ExplorerError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            Self::InvalidPath => "invalid virtual path",
            Self::PathTooLong => "virtual path exceeds byte limit",
            Self::DepthLimitExceeded => "virtual path exceeds depth limit",
            Self::NotFound => "virtual entry not found",
            Self::NotDirectory => "virtual entry is not a directory",
            Self::AlreadyExists => "virtual entry already exists",
            Self::CapacityExceeded => "virtual tree exceeds node limit",
            Self::ListingLimitExceeded => "virtual directory listing exceeds entry limit",
        })
    }
}

impl std::error::Error for ExplorerError {}
