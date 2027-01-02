use serde::{Deserialize, Serialize};
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TreeSortPolicy {
    pub mode: String,
    pub direction: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folders_first: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceTreeSortConfig {
    pub default_policy: TreeSortPolicy,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub folder_overrides: Option<HashMap<String, TreeSortPolicy>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub manual_order: Option<HashMap<String, Vec<String>>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceConfig {
    pub schema_version: u32,
    pub workspace_id: String,
    pub name: String,
    pub default_document_theme_id: String,
    pub preferred_link_format: String,
    pub pinned_paths: Vec<String>,
    pub expanded_folders: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tree_sort: Option<WorkspaceTreeSortConfig>,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub root_path: String,
    pub config: WorkspaceConfig,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vault_protocol_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceNode {
    pub relative_path: String,
    pub name: String,
    pub file_name: String,
    pub node_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_kind: Option<String>,
    pub size_bytes: u64,
    pub updated_at_ms: i64,
    pub created_at_ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<WorkspaceNode>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TrashItem {
    pub trash_id: String,
    pub original_relative_path: String,
    pub file_name: String,
    pub node_type: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    pub deleted_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateDocumentRequest {
    pub parent_folder_path: String,
    pub name: String,
    pub content_kind: String,
    pub initial_content: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameOrMoveResult {
    pub old_relative_path: String,
    pub new_relative_path: String,
    pub updated_reference_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WriteDocumentResult {
    pub updated_at_ms: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_hash: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMetadataEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub document_theme_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pinned: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub locked: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub page_width: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentMetadataStore {
    pub schema_version: u32,
    pub entries: HashMap<String, DocumentMetadataEntry>,
}

impl Default for DocumentMetadataStore {
    fn default() -> Self {
        Self {
            schema_version: 1,
            entries: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchQuery {
    pub keyword: String,
    pub content_kinds: Option<Vec<String>>,
    pub tags: Option<Vec<String>>,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResultItem {
    pub relative_path: String,
    pub title: String,
    pub content_kind: String,
    pub snippet: String,
    pub tags: Vec<String>,
    pub updated_at_ms: i64,
    pub score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BacklinkItem {
    pub source_relative_path: String,
    pub source_title: String,
    pub source_content_kind: String,
    pub excerpt: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexStatus {
    pub indexed_document_count: usize,
    pub last_indexed_at_ms: Option<i64>,
    pub is_rebuilding: bool,
    pub tokenizer_name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalChangeEvent {
    pub kind: String,
    pub relative_path: String,
    pub timestamp_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetEntry {
    pub asset_path: String,
    pub file_name: String,
    pub mime_type: String,
    pub size_bytes: u64,
    pub updated_at_ms: i64,
    pub referenced_by: Vec<String>,
    pub is_orphan: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAssetRequest {
    pub file_name: String,
    pub mime_type: String,
    pub bytes_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveAssetResult {
    pub asset_path: String,
    pub file_name: String,
    pub mime_type: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteAssetsResult {
    pub deleted_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PickedLocalAsset {
    pub file_name: String,
    pub mime_type: String,
    pub bytes_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotEntry {
    pub id: String,
    pub created_at_ms: i64,
    pub reason: String,
    pub file_count: usize,
    pub total_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RestoreSnapshotResult {
    pub restored_files: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipBackupResult {
    pub output_path: String,
    pub file_count: usize,
    pub total_bytes: u64,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipRestoreValidation {
    pub valid: bool,
    pub dry_run: bool,
    pub note_file_count: usize,
    pub asset_file_count: usize,
    pub config_file_count: usize,
    pub warnings: Vec<String>,
    pub errors: Vec<String>,
    pub restored_files: Option<usize>,
}
