use super::*;

#[test]
fn lists_direct_children_and_parent() {
    let mut fs = FileExplorer::default();
    fs.seed("/docs", EntryKind::Dir, 0).unwrap();
    fs.seed("/docs/a.txt", EntryKind::File, 42).unwrap();
    let root = fs.list("/").unwrap();
    assert_eq!(root.parent, None);
    assert_eq!(root.entries.len(), 1);
    let docs = fs.list("/docs").unwrap();
    assert_eq!(docs.parent.as_deref(), Some("/"));
    assert_eq!(docs.entries[0].name, "a.txt");
    assert_eq!(docs.entries[0].size, 42);
}

#[test]
fn rejects_invalid_paths() {
    let fs = FileExplorer::default();
    for path in [
        "../x", "/../x", "/a/./b", "/a//b", "/a/", "C:/x", "/a\\b", "/a\0b",
    ] {
        assert_eq!(fs.list(path), Err(ExplorerError::InvalidPath));
    }
}

#[test]
fn rejects_missing_file_and_duplicate_nodes() {
    let mut fs = FileExplorer::default();
    assert_eq!(fs.list("/missing"), Err(ExplorerError::NotFound));
    fs.seed("/a", EntryKind::File, 1).unwrap();
    assert_eq!(fs.list("/a"), Err(ExplorerError::NotDirectory));
    assert_eq!(
        fs.seed("/a/b", EntryKind::File, 0),
        Err(ExplorerError::NotDirectory)
    );
    assert_eq!(
        fs.seed("/a", EntryKind::Dir, 0),
        Err(ExplorerError::AlreadyExists)
    );
}
