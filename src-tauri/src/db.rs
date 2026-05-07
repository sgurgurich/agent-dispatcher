use anyhow::Result;
use parking_lot::Mutex;
use rusqlite::{params, Connection};
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use crate::models::{Agent, Folder, Message, Project};

pub struct Db {
    conn: Arc<Mutex<Connection>>,
}

impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let conn = Connection::open(path)?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS folders (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                position INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS summary_cache (
                cache_key TEXT PRIMARY KEY,
                path TEXT NOT NULL,
                code_hash TEXT NOT NULL,
                model TEXT NOT NULL,
                kind TEXT,
                name TEXT,
                summary TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_summary_cache_locator
                ON summary_cache(path, kind, name);
            "#,
        )?;

        migrate_to_projects_agents(&conn)?;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    // -------- projects --------

    pub fn create_project(&self, p: &Project) -> Result<()> {
        let c = self.conn.lock();
        let next_position: i64 = next_top_project_position(&c, p.folder_id.as_deref())?;
        c.execute(
            "INSERT INTO projects (id, name, cwd, folder_id, position, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![p.id, p.name, p.cwd, p.folder_id, next_position, p.created_at, p.updated_at],
        )?;
        Ok(())
    }

    pub fn list_projects(&self) -> Result<Vec<Project>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, name, cwd, folder_id, position, created_at, updated_at
             FROM projects
             ORDER BY folder_id IS NOT NULL, folder_id, position ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Project {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    cwd: r.get(2)?,
                    folder_id: r.get(3)?,
                    position: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_project(&self, id: &str) -> Result<Option<Project>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, name, cwd, folder_id, position, created_at, updated_at
             FROM projects WHERE id = ?1",
        )?;
        let mut rows = stmt.query(params![id])?;
        if let Some(r) = rows.next()? {
            Ok(Some(Project {
                id: r.get(0)?,
                name: r.get(1)?,
                cwd: r.get(2)?,
                folder_id: r.get(3)?,
                position: r.get(4)?,
                created_at: r.get(5)?,
                updated_at: r.get(6)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn delete_project(&self, id: &str) -> Result<()> {
        let c = self.conn.lock();
        c.execute("DELETE FROM projects WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn rename_project(&self, id: &str, name: &str, now: i64) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "UPDATE projects SET name = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, name, now],
        )?;
        Ok(())
    }

    pub fn reorder_projects_in_folder(
        &self,
        folder_id: Option<&str>,
        ordered_ids: &[String],
        now: i64,
    ) -> Result<()> {
        let c = self.conn.lock();
        let tx = c.unchecked_transaction()?;
        for (idx, id) in ordered_ids.iter().enumerate() {
            tx.execute(
                "UPDATE projects SET position = ?2, updated_at = ?3
                 WHERE id = ?1 AND ((?4 IS NULL AND folder_id IS NULL) OR folder_id = ?4)",
                params![id, idx as i64, now, folder_id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn move_project_to_folder(
        &self,
        id: &str,
        folder_id: Option<&str>,
        now: i64,
    ) -> Result<()> {
        let c = self.conn.lock();
        let tx = c.unchecked_transaction()?;
        tx.execute(
            "UPDATE projects SET position = position + 1
             WHERE ((?1 IS NULL AND folder_id IS NULL) OR folder_id = ?1) AND id != ?2",
            params![folder_id, id],
        )?;
        tx.execute(
            "UPDATE projects SET folder_id = ?2, position = 0, updated_at = ?3 WHERE id = ?1",
            params![id, folder_id, now],
        )?;
        tx.commit()?;
        Ok(())
    }

    // -------- agents --------

    pub fn create_agent(&self, a: &Agent) -> Result<()> {
        let c = self.conn.lock();
        let next_position: i64 = next_agent_position(&c, &a.project_id)?;
        c.execute(
            "INSERT INTO agents (id, project_id, title, model, sdk_session_id, position, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![a.id, a.project_id, a.title, a.model, a.sdk_session_id, next_position, a.created_at, a.updated_at],
        )?;
        Ok(())
    }

    pub fn list_agents(&self, project_id: &str) -> Result<Vec<Agent>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, project_id, title, model, sdk_session_id, position, created_at, updated_at
             FROM agents WHERE project_id = ?1 ORDER BY position ASC",
        )?;
        let rows = stmt
            .query_map(params![project_id], |r| {
                Ok(Agent {
                    id: r.get(0)?,
                    project_id: r.get(1)?,
                    title: r.get(2)?,
                    model: r.get(3)?,
                    sdk_session_id: r.get(4)?,
                    position: r.get(5)?,
                    created_at: r.get(6)?,
                    updated_at: r.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_agent(&self, id: &str) -> Result<Option<Agent>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, project_id, title, model, sdk_session_id, position, created_at, updated_at
             FROM agents WHERE id = ?1",
        )?;
        let mut rows = stmt.query(params![id])?;
        if let Some(r) = rows.next()? {
            Ok(Some(Agent {
                id: r.get(0)?,
                project_id: r.get(1)?,
                title: r.get(2)?,
                model: r.get(3)?,
                sdk_session_id: r.get(4)?,
                position: r.get(5)?,
                created_at: r.get(6)?,
                updated_at: r.get(7)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn delete_agent(&self, id: &str) -> Result<()> {
        let c = self.conn.lock();
        c.execute("DELETE FROM agents WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn rename_agent(&self, id: &str, title: &str, now: i64) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "UPDATE agents SET title = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, title, now],
        )?;
        Ok(())
    }

    pub fn update_agent_sdk_id(&self, id: &str, sdk_id: &str, now: i64) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "UPDATE agents SET sdk_session_id = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, sdk_id, now],
        )?;
        Ok(())
    }

    pub fn update_agent_model(&self, id: &str, model: &str, now: i64) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "UPDATE agents SET model = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, model, now],
        )?;
        Ok(())
    }

    pub fn reorder_agents(&self, project_id: &str, ordered_ids: &[String], now: i64) -> Result<()> {
        let c = self.conn.lock();
        let tx = c.unchecked_transaction()?;
        for (idx, id) in ordered_ids.iter().enumerate() {
            tx.execute(
                "UPDATE agents SET position = ?2, updated_at = ?3
                 WHERE id = ?1 AND project_id = ?4",
                params![id, idx as i64, now, project_id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    // -------- folders --------

    pub fn list_folders(&self) -> Result<Vec<Folder>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, name, position, created_at, updated_at
             FROM folders ORDER BY position ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Folder {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    position: r.get(2)?,
                    created_at: r.get(3)?,
                    updated_at: r.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn create_folder(&self, f: &Folder) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "INSERT INTO folders (id, name, position, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![f.id, f.name, f.position, f.created_at, f.updated_at],
        )?;
        Ok(())
    }

    pub fn next_folder_position(&self) -> Result<i64> {
        let c = self.conn.lock();
        let n: Option<i64> = c
            .query_row("SELECT MAX(position) + 1 FROM folders", [], |r| r.get(0))
            .ok();
        Ok(n.unwrap_or(0))
    }

    pub fn rename_folder(&self, id: &str, name: &str, now: i64) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "UPDATE folders SET name = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, name, now],
        )?;
        Ok(())
    }

    pub fn delete_folder(&self, id: &str, now: i64) -> Result<()> {
        let c = self.conn.lock();
        let tx = c.unchecked_transaction()?;
        // Move projects to ungrouped, preserving relative order at the bottom.
        tx.execute(
            "UPDATE projects
             SET position = position + (SELECT COALESCE(MAX(position), -1) + 1 FROM projects WHERE folder_id IS NULL),
                 folder_id = NULL,
                 updated_at = ?2
             WHERE folder_id = ?1",
            params![id, now],
        )?;
        tx.execute("DELETE FROM folders WHERE id = ?1", params![id])?;
        tx.commit()?;
        Ok(())
    }

    pub fn reorder_folders(&self, ordered_ids: &[String], now: i64) -> Result<()> {
        let c = self.conn.lock();
        let tx = c.unchecked_transaction()?;
        for (idx, id) in ordered_ids.iter().enumerate() {
            tx.execute(
                "UPDATE folders SET position = ?2, updated_at = ?3 WHERE id = ?1",
                params![id, idx as i64, now],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    // -------- messages --------

    pub fn insert_message(
        &self,
        agent_id: &str,
        role: &str,
        content_json: &str,
        created_at: i64,
    ) -> Result<i64> {
        let c = self.conn.lock();
        c.execute(
            "INSERT INTO messages (agent_id, role, content_json, created_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![agent_id, role, content_json, created_at],
        )?;
        Ok(c.last_insert_rowid())
    }

    pub fn list_messages(&self, agent_id: &str) -> Result<Vec<Message>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, agent_id, role, content_json, created_at
             FROM messages WHERE agent_id = ?1 ORDER BY id ASC",
        )?;
        let rows = stmt
            .query_map(params![agent_id], |r| {
                Ok(Message {
                    id: r.get(0)?,
                    agent_id: r.get(1)?,
                    role: r.get(2)?,
                    content_json: r.get(3)?,
                    created_at: r.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    // -------- summary cache --------

    pub fn get_summary_cache(&self, cache_key: &str) -> Result<Option<String>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare("SELECT summary FROM summary_cache WHERE cache_key = ?1")?;
        let mut rows = stmt.query(params![cache_key])?;
        if let Some(r) = rows.next()? {
            Ok(Some(r.get(0)?))
        } else {
            Ok(None)
        }
    }

    pub fn put_summary_cache(
        &self,
        cache_key: &str,
        path: &str,
        code_hash: &str,
        model: &str,
        kind: Option<&str>,
        name: Option<&str>,
        summary: &str,
        created_at: i64,
    ) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "INSERT OR REPLACE INTO summary_cache
                (cache_key, path, code_hash, model, kind, name, summary, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
            params![cache_key, path, code_hash, model, kind, name, summary, created_at],
        )?;
        Ok(())
    }

    pub fn prune_stale_summaries(
        &self,
        path: &str,
        kind: Option<&str>,
        name: Option<&str>,
        keep_code_hash: &str,
    ) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "DELETE FROM summary_cache
             WHERE path = ?1
               AND IFNULL(kind, '') = IFNULL(?2, '')
               AND IFNULL(name, '') = IFNULL(?3, '')
               AND code_hash != ?4",
            params![path, kind, name, keep_code_hash],
        )?;
        Ok(())
    }
}

impl Clone for Db {
    fn clone(&self) -> Self {
        Self {
            conn: self.conn.clone(),
        }
    }
}

fn next_top_project_position(c: &Connection, folder_id: Option<&str>) -> Result<i64> {
    c.execute(
        "UPDATE projects SET position = position + 1
         WHERE (?1 IS NULL AND folder_id IS NULL) OR folder_id = ?1",
        params![folder_id],
    )?;
    Ok(0)
}

fn next_agent_position(c: &Connection, project_id: &str) -> Result<i64> {
    let n: Option<i64> = c
        .query_row(
            "SELECT MAX(position) + 1 FROM agents WHERE project_id = ?1",
            params![project_id],
            |r| r.get(0),
        )
        .ok();
    Ok(n.unwrap_or(0))
}

fn table_exists(c: &Connection, name: &str) -> Result<bool> {
    let n: Option<i64> = c
        .query_row(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1",
            params![name],
            |r| r.get(0),
        )
        .ok();
    Ok(n.is_some())
}

/// One-shot migration: split the legacy `sessions` table into `projects`
/// (workspace + folder placement) and `agents` (individual chat threads with
/// model and SDK resumption token). Each old session becomes one project +
/// one agent. Messages are re-pointed from `session_id` to `agent_id` by
/// rebuilding the table. Idempotent: if `projects` already exists, it does
/// nothing.
fn migrate_to_projects_agents(c: &Connection) -> Result<()> {
    if table_exists(c, "projects")? {
        return Ok(());
    }

    let tx = c.unchecked_transaction()?;

    tx.execute_batch(
        r#"
        CREATE TABLE projects (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            cwd TEXT NOT NULL,
            folder_id TEXT,
            position INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE agents (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            title TEXT NOT NULL,
            model TEXT NOT NULL,
            sdk_session_id TEXT,
            position INTEGER NOT NULL DEFAULT 0,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE INDEX idx_agents_project ON agents(project_id, position);
        "#,
    )?;

    let has_sessions = table_exists(&tx, "sessions")?;
    if !has_sessions {
        // Fresh install — also create a clean messages table if it's missing.
        if !table_exists(&tx, "messages")? {
            tx.execute_batch(
                r#"
                CREATE TABLE messages (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
                    role TEXT NOT NULL,
                    content_json TEXT NOT NULL,
                    created_at INTEGER NOT NULL
                );
                CREATE INDEX idx_messages_agent ON messages(agent_id, created_at);
                "#,
            )?;
        }
        tx.commit()?;
        return Ok(());
    }

    // Read existing sessions. Older rows may not have folder_id / position
    // columns yet — defensive query handles both.
    let cols = pragma_columns(&tx, "sessions")?;
    let has_folder = cols.iter().any(|n| n == "folder_id");
    let has_position = cols.iter().any(|n| n == "position");

    let select_sql = format!(
        "SELECT id, title, cwd, model, sdk_session_id, {}, {}, created_at, updated_at FROM sessions",
        if has_folder { "folder_id" } else { "NULL" },
        if has_position { "position" } else { "0" },
    );

    let mut session_to_agent: HashMap<String, String> = HashMap::new();
    {
        let mut stmt = tx.prepare(&select_sql)?;
        let rows = stmt
            .query_map([], |r| {
                let id: String = r.get(0)?;
                let title: String = r.get(1)?;
                let cwd: String = r.get(2)?;
                let model: String = r.get(3)?;
                let sdk: Option<String> = r.get(4)?;
                let folder_id: Option<String> = r.get(5)?;
                let position: i64 = r.get(6)?;
                let created_at: i64 = r.get(7)?;
                let updated_at: i64 = r.get(8)?;
                Ok((id, title, cwd, model, sdk, folder_id, position, created_at, updated_at))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (id, title, cwd, model, sdk, folder_id, position, created_at, updated_at) in rows {
            // Project keeps the old session id so folders/positions remain stable.
            tx.execute(
                "INSERT INTO projects (id, name, cwd, folder_id, position, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![id, title, cwd, folder_id, position, created_at, updated_at],
            )?;
            // Agent gets a fresh id.
            let agent_id = uuid::Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO agents (id, project_id, title, model, sdk_session_id, position, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, ?7)",
                params![agent_id, id, title, model, sdk, created_at, updated_at],
            )?;
            session_to_agent.insert(id, agent_id);
        }
    }

    // Rebuild messages with agent_id. The old FK to sessions(id) is dropped.
    let has_messages = table_exists(&tx, "messages")?;
    if has_messages {
        tx.execute("ALTER TABLE messages RENAME TO messages_old", [])?;
    }
    tx.execute_batch(
        r#"
        CREATE TABLE messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            agent_id TEXT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
            role TEXT NOT NULL,
            content_json TEXT NOT NULL,
            created_at INTEGER NOT NULL
        );
        CREATE INDEX idx_messages_agent ON messages(agent_id, created_at);
        "#,
    )?;
    if has_messages {
        let mut stmt = tx.prepare(
            "SELECT session_id, role, content_json, created_at FROM messages_old ORDER BY id ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                let session_id: String = r.get(0)?;
                let role: String = r.get(1)?;
                let content_json: String = r.get(2)?;
                let created_at: i64 = r.get(3)?;
                Ok((session_id, role, content_json, created_at))
            })?
            .collect::<Result<Vec<_>, _>>()?;
        for (session_id, role, content_json, created_at) in rows {
            if let Some(agent_id) = session_to_agent.get(&session_id) {
                tx.execute(
                    "INSERT INTO messages (agent_id, role, content_json, created_at)
                     VALUES (?1, ?2, ?3, ?4)",
                    params![agent_id, role, content_json, created_at],
                )?;
            }
        }
        tx.execute("DROP TABLE messages_old", [])?;
    }

    tx.execute("DROP TABLE sessions", [])?;
    tx.commit()?;
    Ok(())
}

fn pragma_columns(c: &Connection, table: &str) -> Result<Vec<String>> {
    let mut stmt = c.prepare(&format!("PRAGMA table_info({})", table))?;
    let names = stmt
        .query_map([], |r| r.get::<_, String>(1))?
        .filter_map(|n| n.ok())
        .collect();
    Ok(names)
}
