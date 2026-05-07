use anyhow::Result;
use parking_lot::Mutex;
use rusqlite::{params, Connection};
use std::path::Path;
use std::sync::Arc;

use crate::models::{Folder, Message, Session};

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

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                cwd TEXT NOT NULL,
                model TEXT NOT NULL,
                sdk_session_id TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
                role TEXT NOT NULL,
                content_json TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_messages_session
                ON messages(session_id, created_at);

            CREATE TABLE IF NOT EXISTS folders (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                position INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );
            "#,
        )?;
        // No FK on folder_id — we maintain consistency in app code, and
        // SQLite ALTER TABLE has tight rules around adding REFERENCES
        // clauses to existing tables.
        let added_folder = add_column_if_missing(&conn, "sessions", "folder_id", "TEXT")?;
        let added_position = add_column_if_missing(
            &conn,
            "sessions",
            "position",
            "INTEGER NOT NULL DEFAULT 0",
        )?;
        if added_position {
            // First migration: seed positions to preserve the previous
            // updated_at-DESC ordering so the sidebar doesn't shuffle.
            conn.execute_batch(
                r#"
                WITH ranked AS (
                  SELECT id, ROW_NUMBER() OVER (ORDER BY updated_at DESC) - 1 AS rn
                  FROM sessions
                )
                UPDATE sessions
                SET position = (SELECT rn FROM ranked WHERE ranked.id = sessions.id);
                "#,
            )?;
        }
        let _ = added_folder;

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn create_session(&self, s: &Session) -> Result<()> {
        let c = self.conn.lock();
        // New sessions go to the top of their folder (ungrouped if folder_id is None).
        let next_position: i64 = next_top_position(&c, s.folder_id.as_deref())?;
        c.execute(
            "INSERT INTO sessions (id, title, cwd, model, sdk_session_id, folder_id, position, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
            params![s.id, s.title, s.cwd, s.model, s.sdk_session_id, s.folder_id, next_position, s.created_at, s.updated_at],
        )?;
        Ok(())
    }

    pub fn list_sessions(&self) -> Result<Vec<Session>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, title, cwd, model, sdk_session_id, folder_id, position, created_at, updated_at
             FROM sessions
             ORDER BY folder_id IS NOT NULL, folder_id, position ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Session {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    cwd: r.get(2)?,
                    model: r.get(3)?,
                    sdk_session_id: r.get(4)?,
                    folder_id: r.get(5)?,
                    position: r.get(6)?,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_session(&self, id: &str) -> Result<Option<Session>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, title, cwd, model, sdk_session_id, folder_id, position, created_at, updated_at
             FROM sessions WHERE id = ?1",
        )?;
        let mut rows = stmt.query(params![id])?;
        if let Some(r) = rows.next()? {
            Ok(Some(Session {
                id: r.get(0)?,
                title: r.get(1)?,
                cwd: r.get(2)?,
                model: r.get(3)?,
                sdk_session_id: r.get(4)?,
                folder_id: r.get(5)?,
                position: r.get(6)?,
                created_at: r.get(7)?,
                updated_at: r.get(8)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn delete_session(&self, id: &str) -> Result<()> {
        let c = self.conn.lock();
        c.execute("DELETE FROM sessions WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn update_session_title(&self, id: &str, title: &str, now: i64) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "UPDATE sessions SET title = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, title, now],
        )?;
        Ok(())
    }

    pub fn update_session_sdk_id(&self, id: &str, sdk_id: &str, now: i64) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "UPDATE sessions SET sdk_session_id = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, sdk_id, now],
        )?;
        Ok(())
    }

    pub fn update_session_model(&self, id: &str, model: &str, now: i64) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "UPDATE sessions SET model = ?2, updated_at = ?3 WHERE id = ?1",
            params![id, model, now],
        )?;
        Ok(())
    }

    /// Reorder all sessions inside one folder (or the ungrouped root if
    /// `folder_id` is None). `ordered_ids` lists the new sequence top-to-bottom;
    /// IDs not present are left untouched (defensive — frontend should always
    /// pass the full set).
    pub fn reorder_sessions_in_folder(
        &self,
        folder_id: Option<&str>,
        ordered_ids: &[String],
        now: i64,
    ) -> Result<()> {
        let c = self.conn.lock();
        let tx = c.unchecked_transaction()?;
        for (idx, id) in ordered_ids.iter().enumerate() {
            tx.execute(
                "UPDATE sessions SET position = ?2, updated_at = ?3
                 WHERE id = ?1 AND ((?4 IS NULL AND folder_id IS NULL) OR folder_id = ?4)",
                params![id, idx as i64, now, folder_id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }

    /// Move a session into a (possibly different) folder, placing it at the
    /// top of the destination. Renumbers the destination so positions stay
    /// dense and 0-based.
    pub fn move_session_to_folder(
        &self,
        id: &str,
        folder_id: Option<&str>,
        now: i64,
    ) -> Result<()> {
        let c = self.conn.lock();
        let tx = c.unchecked_transaction()?;
        // Bump existing destination rows down by one.
        tx.execute(
            "UPDATE sessions SET position = position + 1
             WHERE ((?1 IS NULL AND folder_id IS NULL) OR folder_id = ?1) AND id != ?2",
            params![folder_id, id],
        )?;
        // Place the moved session at the top.
        tx.execute(
            "UPDATE sessions SET folder_id = ?2, position = 0, updated_at = ?3 WHERE id = ?1",
            params![id, folder_id, now],
        )?;
        tx.commit()?;
        Ok(())
    }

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
        // Move sessions to ungrouped, preserving their relative order at the bottom.
        tx.execute(
            "UPDATE sessions
             SET position = position + (SELECT COALESCE(MAX(position), -1) + 1 FROM sessions WHERE folder_id IS NULL),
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

    pub fn insert_message(
        &self,
        session_id: &str,
        role: &str,
        content_json: &str,
        created_at: i64,
    ) -> Result<i64> {
        let c = self.conn.lock();
        c.execute(
            "INSERT INTO messages (session_id, role, content_json, created_at)
             VALUES (?1, ?2, ?3, ?4)",
            params![session_id, role, content_json, created_at],
        )?;
        Ok(c.last_insert_rowid())
    }

    pub fn list_messages(&self, session_id: &str) -> Result<Vec<Message>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, session_id, role, content_json, created_at
             FROM messages WHERE session_id = ?1 ORDER BY id ASC",
        )?;
        let rows = stmt
            .query_map(params![session_id], |r| {
                Ok(Message {
                    id: r.get(0)?,
                    session_id: r.get(1)?,
                    role: r.get(2)?,
                    content_json: r.get(3)?,
                    created_at: r.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }
}

impl Clone for Db {
    fn clone(&self) -> Self {
        Self {
            conn: self.conn.clone(),
        }
    }
}

fn add_column_if_missing(
    c: &Connection,
    table: &str,
    column: &str,
    spec: &str,
) -> Result<bool> {
    let mut stmt = c.prepare(&format!("PRAGMA table_info({})", table))?;
    let exists: bool = stmt
        .query_map([], |r| r.get::<_, String>(1))?
        .filter_map(|n| n.ok())
        .any(|n| n == column);
    if exists {
        return Ok(false);
    }
    c.execute(
        &format!("ALTER TABLE {} ADD COLUMN {} {}", table, column, spec),
        [],
    )?;
    Ok(true)
}

fn next_top_position(c: &Connection, folder_id: Option<&str>) -> Result<i64> {
    // Bump existing rows down so the new row gets position 0.
    c.execute(
        "UPDATE sessions SET position = position + 1
         WHERE (?1 IS NULL AND folder_id IS NULL) OR folder_id = ?1",
        params![folder_id],
    )?;
    Ok(0)
}
