use serde::{Deserialize, Serialize};

/// A workspace tied to a directory. Holds one or more agents that share
/// the same `cwd` and folder placement.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Project {
    pub id: String,
    pub name: String,
    pub cwd: String,
    pub folder_id: Option<String>,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

/// A single Claude Code conversation that runs inside a project. Each agent
/// has its own message history, model, and SDK resumption token.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Agent {
    pub id: String,
    pub project_id: String,
    pub title: String,
    pub model: String,
    pub sdk_session_id: Option<String>,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Folder {
    pub id: String,
    pub name: String,
    pub position: i64,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub id: i64,
    pub agent_id: String,
    pub role: String,
    pub content_json: String,
    pub created_at: i64,
}
