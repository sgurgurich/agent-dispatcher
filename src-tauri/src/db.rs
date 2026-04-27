use anyhow::Result;
use parking_lot::Mutex;
use rusqlite::{params, Connection};
use std::path::Path;
use std::sync::Arc;

use crate::models::{Message, Session};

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
            "#,
        )?;
        Ok(Self { conn: Arc::new(Mutex::new(conn)) })
    }

    pub fn create_session(&self, s: &Session) -> Result<()> {
        let c = self.conn.lock();
        c.execute(
            "INSERT INTO sessions (id, title, cwd, model, sdk_session_id, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![s.id, s.title, s.cwd, s.model, s.sdk_session_id, s.created_at, s.updated_at],
        )?;
        Ok(())
    }

    pub fn list_sessions(&self) -> Result<Vec<Session>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, title, cwd, model, sdk_session_id, created_at, updated_at
             FROM sessions ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Session {
                    id: r.get(0)?,
                    title: r.get(1)?,
                    cwd: r.get(2)?,
                    model: r.get(3)?,
                    sdk_session_id: r.get(4)?,
                    created_at: r.get(5)?,
                    updated_at: r.get(6)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_session(&self, id: &str) -> Result<Option<Session>> {
        let c = self.conn.lock();
        let mut stmt = c.prepare(
            "SELECT id, title, cwd, model, sdk_session_id, created_at, updated_at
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
                created_at: r.get(5)?,
                updated_at: r.get(6)?,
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
        Self { conn: self.conn.clone() }
    }
}
