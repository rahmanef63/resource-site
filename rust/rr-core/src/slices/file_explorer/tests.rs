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
fn rejects_invalid_paths_and_control_characters() {
    let mut fs = FileExplorer::default();
    for path in [
        "",
        "../x",
        "/../x",
        "/a/./b",
        "/a//b",
        "/a/",
        "C:/x",
        "/a\\b",
        "/a\0b",
        "/a\nb",
        "/a\rb",
        "/a\tb",
        "/a\x1fb",
        "/a\x7fb",
    ] {
        assert_eq!(fs.list(path), Err(ExplorerError::InvalidPath));
        assert_eq!(
            fs.seed(path, EntryKind::File, 1),
            Err(ExplorerError::InvalidPath)
        );
    }
    assert_eq!(fs.node_count(), 1);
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
    assert_eq!(fs.node_count(), 2);
}

#[test]
fn enforces_path_byte_length_boundary() {
    let mut fs = FileExplorer::default();
    let exact = format!("/{}", "a".repeat(MAX_PATH_BYTES - 1));
    assert_eq!(exact.len(), MAX_PATH_BYTES);
    fs.seed(&exact, EntryKind::File, 10).unwrap();
    assert_eq!(fs.list("/").unwrap().entries.len(), 1);

    let too_long = format!("/{}", "b".repeat(MAX_PATH_BYTES));
    assert_eq!(too_long.len(), MAX_PATH_BYTES + 1);
    assert_eq!(
        fs.seed(&too_long, EntryKind::File, 10),
        Err(ExplorerError::PathTooLong)
    );
    assert_eq!(fs.list(&too_long), Err(ExplorerError::PathTooLong));
    assert_eq!(fs.node_count(), 2);
}

#[test]
fn enforces_path_depth_boundary() {
    let mut fs = FileExplorer::default();
    let mut current = String::new();
    for i in 0..MAX_PATH_DEPTH {
        current.push_str(&format!("/d{i}"));
        fs.seed(&current, EntryKind::Dir, 0).unwrap();
    }
    let deepest = fs.list(&current).unwrap();
    assert!(deepest.entries.is_empty());

    let too_deep = format!("{current}/overflow");
    assert_eq!(
        fs.seed(&too_deep, EntryKind::File, 1),
        Err(ExplorerError::DepthLimitExceeded)
    );
    assert_eq!(fs.list(&too_deep), Err(ExplorerError::DepthLimitExceeded));
    assert_eq!(fs.node_count(), 1 + MAX_PATH_DEPTH);
}

#[test]
fn enforces_node_capacity_and_preserves_state_on_reject() {
    let mut fs = FileExplorer::with_limits(4, 10);
    fs.seed("/a", EntryKind::File, 1).unwrap();
    fs.seed("/b", EntryKind::File, 2).unwrap();
    fs.seed("/c", EntryKind::File, 3).unwrap();
    assert_eq!(fs.node_count(), 4);

    assert_eq!(
        fs.seed("/d", EntryKind::File, 4),
        Err(ExplorerError::CapacityExceeded)
    );
    assert_eq!(fs.node_count(), 4);
    let names: Vec<String> = fs
        .list("/")
        .unwrap()
        .entries
        .into_iter()
        .map(|entry| entry.name)
        .collect();
    assert_eq!(names, vec!["a", "b", "c"]);
}

#[test]
fn enforces_listing_entry_cap_boundary() {
    let mut fs = FileExplorer::with_limits(16, 2);
    fs.seed("/a", EntryKind::File, 1).unwrap();
    fs.seed("/b", EntryKind::File, 2).unwrap();
    assert_eq!(fs.list("/").unwrap().entries.len(), 2);

    fs.seed("/c", EntryKind::File, 3).unwrap();
    assert_eq!(fs.list("/"), Err(ExplorerError::ListingLimitExceeded));
}
