use rusqlite::OptionalExtension;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Conversation {
    pub id: String,
    pub title: String,
    pub model: Option<String>,
    pub system_prompt: Option<String>,
    pub workspace: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
    #[serde(default)]
    pub message_count: i64,
    #[serde(default)]
    pub meta: Option<String>,
    #[serde(default)]
    pub is_team: bool,
    #[serde(default)]
    pub team_icon: Option<String>,
    #[serde(default)]
    pub team_color: Option<String>,
    #[serde(default)]
    pub last_reply: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct TeamChatSettings {
    pub icon: String,
    #[serde(default)]
    pub color: String,
    pub instructions: String,
    pub roster_ids: Vec<String>,
    pub lead_agent_id: Option<String>,
    #[serde(default)]
    pub chat_only_memory: bool,
}

#[derive(Debug, Clone)]
pub struct MemoryRecord {
    pub content: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemoryEntry {
    pub id: String,
    pub scope: String,
    pub conversation_id: String,
    pub conversation_title: Option<String>,
    pub content: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub id: String,
    pub conversation_id: String,
    pub role: String,
    pub content: String,
    pub created_at: i64,
    #[serde(default)]
    pub meta: Option<String>,
}

pub fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

pub fn open() -> anyhow::Result<Connection> {
    open_database(data_dir().join("chats.db"))
}

pub fn open_megathread() -> anyhow::Result<Connection> {
    open_database(data_dir().join("megathread.db"))
}

fn open_database(path: PathBuf) -> anyhow::Result<Connection> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let conn = Connection::open(path)?;
    conn.pragma_update(None, "journal_mode", "WAL")?;
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS conversations (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            model TEXT,
            system_prompt TEXT,
            workspace TEXT,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS messages (
            id TEXT PRIMARY KEY,
            conversation_id TEXT NOT NULL,
            role TEXT NOT NULL,
            content TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            meta TEXT
        );
        -- A team run is a distinct unit inside the visible conversation. Messages
        -- keep their normal UI ordering while run membership and speaker identity
        -- are explicit and queryable rather than inferred from prompt text.
        CREATE TABLE IF NOT EXISTS team_runs (
            id TEXT PRIMARY KEY,
            conversation_id TEXT NOT NULL,
            user_message_id TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            roster_json TEXT NOT NULL,
            lead_agent_id TEXT
        );
        CREATE TABLE IF NOT EXISTS team_run_messages (
            run_id TEXT NOT NULL,
            message_id TEXT NOT NULL,
            agent_id TEXT NOT NULL,
            pass TEXT NOT NULL DEFAULT 'initial',
            PRIMARY KEY(run_id, message_id)
        );
        CREATE TABLE IF NOT EXISTS team_chat_settings (
            conversation_id TEXT PRIMARY KEY,
            icon TEXT NOT NULL DEFAULT 'users',
            color TEXT NOT NULL DEFAULT 'plum',
            instructions TEXT NOT NULL DEFAULT '',
            roster_json TEXT NOT NULL DEFAULT '[]',
            lead_agent_id TEXT,
            chat_only_memory INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS agent_memories (
            scope TEXT NOT NULL,
            conversation_id TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL,
            updated_at INTEGER NOT NULL,
            PRIMARY KEY(scope, conversation_id)
        );
        CREATE TABLE IF NOT EXISTS agent_memory_items (
            id TEXT PRIMARY KEY,
            scope TEXT NOT NULL,
            conversation_id TEXT NOT NULL DEFAULT '',
            content TEXT NOT NULL,
            created_at INTEGER NOT NULL,
            updated_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_agent_memory_items_scope ON agent_memory_items(scope, conversation_id, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_team_runs_conversation ON team_runs(conversation_id, created_at);
        CREATE INDEX IF NOT EXISTS idx_team_run_messages_message ON team_run_messages(message_id);
        CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        "#,
    )?;
    let has_meta: bool = conn
        .prepare("PRAGMA table_info(conversations)")?
        .query_map([], |r| r.get::<_, String>(1))?
        .filter_map(Result::ok)
        .any(|name| name == "meta");
    if !has_meta {
        let _ = conn.execute("ALTER TABLE conversations ADD COLUMN meta TEXT", []);
    }
    let has_chat_only_memory: bool = conn
        .prepare("PRAGMA table_info(team_chat_settings)")?
        .query_map([], |r| r.get::<_, String>(1))?
        .filter_map(Result::ok)
        .any(|name| name == "chat_only_memory");
    if !has_chat_only_memory {
        conn.execute(
            "ALTER TABLE team_chat_settings ADD COLUMN chat_only_memory INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
    }
    let has_team_color: bool = conn
        .prepare("PRAGMA table_info(team_chat_settings)")?
        .query_map([], |r| r.get::<_, String>(1))?
        .filter_map(Result::ok)
        .any(|name| name == "color");
    if !has_team_color {
        conn.execute(
            "ALTER TABLE team_chat_settings ADD COLUMN color TEXT NOT NULL DEFAULT 'plum'",
            [],
        )?;
    }
    Ok(conn)
}

/// Move chats created for the reserved Megathread Agent into its private store.
/// Older CrewBot builds only read `chats.db`, so removing these rows there keeps
/// the dedicated pet and its transcript out of their normal chat list.
pub fn isolate_megathread_conversations(
    regular: &mut Connection,
    megathread_path: &std::path::Path,
    agent_id: &str,
) -> rusqlite::Result<usize> {
    regular.execute(
        "ATTACH DATABASE ?1 AS megathread_store",
        [megathread_path.to_string_lossy().as_ref()],
    )?;

    let result = (|| {
        let tx = regular.transaction()?;
        let ids = {
            let mut statement = tx.prepare("SELECT id, meta FROM main.conversations")?;
            let rows = statement
                .query_map([], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, Option<String>>(1)?))
                })?
                .filter_map(Result::ok)
                .filter_map(|(id, meta)| {
                    let value = meta
                        .as_deref()
                        .and_then(|raw| serde_json::from_str::<serde_json::Value>(raw).ok());
                    value
                        .as_ref()
                        .and_then(|value| value.get("agent_id"))
                        .and_then(serde_json::Value::as_str)
                        .is_some_and(|id| id == agent_id)
                        .then_some(id)
                })
                .collect::<Vec<_>>();
            rows
        };

        for id in &ids {
            tx.execute(
                "INSERT OR IGNORE INTO megathread_store.conversations
                 SELECT * FROM main.conversations WHERE id = ?1",
                [id],
            )?;
            tx.execute(
                "INSERT OR IGNORE INTO megathread_store.messages
                 SELECT * FROM main.messages WHERE conversation_id = ?1",
                [id],
            )?;
            tx.execute(
                "INSERT OR IGNORE INTO megathread_store.team_runs
                 SELECT * FROM main.team_runs WHERE conversation_id = ?1",
                [id],
            )?;
            tx.execute(
                "INSERT OR IGNORE INTO megathread_store.team_run_messages
                 SELECT * FROM main.team_run_messages
                 WHERE run_id IN (SELECT id FROM main.team_runs WHERE conversation_id = ?1)",
                [id],
            )?;
            tx.execute(
                "INSERT OR IGNORE INTO megathread_store.team_chat_settings
                 SELECT * FROM main.team_chat_settings WHERE conversation_id = ?1",
                [id],
            )?;
            tx.execute(
                "INSERT OR IGNORE INTO megathread_store.agent_memories
                 SELECT * FROM main.agent_memories
                 WHERE scope = 'team_chat' AND conversation_id = ?1",
                [id],
            )?;

            tx.execute(
                "DELETE FROM main.team_run_messages
                 WHERE run_id IN (SELECT id FROM main.team_runs WHERE conversation_id = ?1)",
                [id],
            )?;
            tx.execute(
                "DELETE FROM main.team_runs WHERE conversation_id = ?1",
                [id],
            )?;
            tx.execute(
                "DELETE FROM main.team_chat_settings WHERE conversation_id = ?1",
                [id],
            )?;
            tx.execute(
                "DELETE FROM main.agent_memories WHERE scope = 'team_chat' AND conversation_id = ?1",
                [id],
            )?;
            tx.execute("DELETE FROM main.messages WHERE conversation_id = ?1", [id])?;
            tx.execute("DELETE FROM main.conversations WHERE id = ?1", [id])?;
        }
        tx.commit()?;
        Ok(ids.len())
    })();

    let detach = regular.execute_batch("DETACH DATABASE megathread_store");
    match (result, detach) {
        (Ok(count), Ok(())) => Ok(count),
        (Err(error), _) => Err(error),
        (Ok(_), Err(error)) => Err(error),
    }
}

/// Read a CrewBot environment variable.
pub fn env_var(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

pub fn data_dir() -> PathBuf {
    let base = std::env::var("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home().join(".local/share"));
    base.join("crewbot")
}

pub fn config_dir() -> PathBuf {
    let base = std::env::var("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| home().join(".config"));
    base.join("crewbot")
}

pub fn home() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_else(|_| "/".into()))
}

pub fn list_conversations(
    conn: &Connection,
    q: Option<&str>,
) -> rusqlite::Result<Vec<Conversation>> {
    let sql = match q {
        Some(_) => {
            "SELECT c.id, c.title, c.model, c.system_prompt, c.workspace, c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id), c.meta,
              (EXISTS (SELECT 1 FROM team_runs tr WHERE tr.conversation_id = c.id)
                OR EXISTS (SELECT 1 FROM team_chat_settings ts WHERE ts.conversation_id = c.id)),
              (SELECT icon FROM team_chat_settings ts WHERE ts.conversation_id = c.id),
              (SELECT color FROM team_chat_settings ts WHERE ts.conversation_id = c.id),
              (SELECT substr(m.content, 1, 400) FROM messages m
                WHERE m.conversation_id = c.id AND m.role = 'assistant'
                ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1)
             FROM conversations c
             WHERE c.title LIKE '%' || ?1 || '%'
                OR EXISTS (SELECT 1 FROM messages m2 WHERE m2.conversation_id = c.id AND m2.content LIKE '%' || ?1 || '%')
             ORDER BY c.updated_at DESC"
        }
        None => {
            "SELECT c.id, c.title, c.model, c.system_prompt, c.workspace, c.created_at, c.updated_at,
              (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id), c.meta,
              (EXISTS (SELECT 1 FROM team_runs tr WHERE tr.conversation_id = c.id)
                OR EXISTS (SELECT 1 FROM team_chat_settings ts WHERE ts.conversation_id = c.id)),
              (SELECT icon FROM team_chat_settings ts WHERE ts.conversation_id = c.id),
              (SELECT color FROM team_chat_settings ts WHERE ts.conversation_id = c.id),
              (SELECT substr(m.content, 1, 400) FROM messages m
                WHERE m.conversation_id = c.id AND m.role = 'assistant'
                ORDER BY m.created_at DESC, m.rowid DESC LIMIT 1)
             FROM conversations c ORDER BY c.updated_at DESC"
        }
    };
    let mut stmt = conn.prepare(sql)?;
    let map = |r: &rusqlite::Row| -> rusqlite::Result<Conversation> {
        Ok(Conversation {
            id: r.get(0)?,
            title: r.get(1)?,
            model: r.get(2)?,
            system_prompt: r.get(3)?,
            workspace: r.get(4)?,
            created_at: r.get(5)?,
            updated_at: r.get(6)?,
            message_count: r.get(7)?,
            meta: r.get(8)?,
            is_team: r.get(9)?,
            team_icon: r.get(10)?,
            team_color: r.get(11)?,
            last_reply: r.get(12)?,
        })
    };
    let rows = match q {
        Some(q) => stmt
            .query_map(params![q], map)?
            .collect::<Result<Vec<_>, _>>()?,
        None => stmt.query_map([], map)?.collect::<Result<Vec<_>, _>>()?,
    };
    Ok(rows)
}

pub fn create_conversation(
    conn: &Connection,
    title: &str,
    model: Option<&str>,
    workspace: Option<&str>,
) -> rusqlite::Result<Conversation> {
    let id = uuid::Uuid::new_v4().to_string();
    let t = now();
    conn.execute(
        "INSERT INTO conversations(id, title, model, workspace, created_at, updated_at) VALUES(?1,?2,?3,?4,?5,?6)",
        params![id, title, model, workspace, t, t],
    )?;
    Ok(Conversation {
        id,
        title: title.to_string(),
        model: model.map(|s| s.to_string()),
        system_prompt: None,
        workspace: workspace.map(|s| s.to_string()),
        created_at: t,
        updated_at: t,
        message_count: 0,
        meta: None,
        is_team: false,
        team_icon: None,
        team_color: None,
        last_reply: None,
    })
}

pub fn team_chat_settings(
    conn: &Connection,
    conversation_id: &str,
) -> rusqlite::Result<Option<TeamChatSettings>> {
    let saved: Option<(String, String, String, String, Option<String>, bool)> = conn
        .query_row(
            "SELECT icon, color, instructions, roster_json, lead_agent_id, chat_only_memory
             FROM team_chat_settings WHERE conversation_id = ?1",
            [conversation_id],
            |r| {
                Ok((
                    r.get(0)?,
                    r.get(1)?,
                    r.get(2)?,
                    r.get(3)?,
                    r.get(4)?,
                    r.get(5)?,
                ))
            },
        )
        .optional()?;

    let Some((icon, color, instructions, roster_json, lead_agent_id, chat_only_memory)) = saved
    else {
        let legacy: Option<(String, Option<String>)> = conn
            .query_row(
                "SELECT roster_json, lead_agent_id FROM team_runs
                 WHERE conversation_id = ?1 ORDER BY created_at DESC LIMIT 1",
                [conversation_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;
        return Ok(legacy.map(|(roster_json, lead_agent_id)| TeamChatSettings {
            icon: "users".into(),
            color: "plum".into(),
            instructions: String::new(),
            roster_ids: serde_json::from_str::<Vec<serde_json::Value>>(&roster_json)
                .unwrap_or_default()
                .iter()
                .filter_map(|member| {
                    member
                        .get("id")
                        .and_then(|id| id.as_str())
                        .map(str::to_owned)
                })
                .collect(),
            lead_agent_id,
            chat_only_memory: false,
        }));
    };

    Ok(Some(TeamChatSettings {
        icon,
        color,
        instructions,
        roster_ids: serde_json::from_str::<Vec<String>>(&roster_json).unwrap_or_default(),
        lead_agent_id,
        chat_only_memory,
    }))
}

pub fn memory_record(
    conn: &Connection,
    scope: &str,
    conversation_id: &str,
) -> rusqlite::Result<Option<MemoryRecord>> {
    let legacy = conn.query_row(
        "SELECT content, updated_at FROM agent_memories WHERE scope = ?1 AND conversation_id = ?2",
        params![scope, conversation_id],
        |row| {
            Ok(MemoryRecord {
                content: row.get(0)?,
                updated_at: row.get(1)?,
            })
        },
    ).optional()?;
    let mut stmt = conn.prepare(
        "SELECT content, updated_at FROM agent_memory_items WHERE scope = ?1 AND conversation_id = ?2 ORDER BY created_at, id",
    )?;
    let items = stmt
        .query_map(params![scope, conversation_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })?
        .collect::<Result<Vec<_>, _>>()?;
    if legacy.is_none() && items.is_empty() {
        return Ok(None);
    }
    let mut parts = Vec::with_capacity(items.len() + usize::from(legacy.is_some()));
    let mut updated_at = 0;
    if let Some(record) = legacy {
        updated_at = updated_at.max(record.updated_at);
        if !record.content.trim().is_empty() {
            parts.push(record.content);
        }
    }
    for (content, item_updated_at) in items {
        updated_at = updated_at.max(item_updated_at);
        if !content.trim().is_empty() {
            parts.push(content);
        }
    }
    Ok(Some(MemoryRecord {
        content: parts.join("\n\n"),
        updated_at,
    }))
}

pub fn put_memory(
    conn: &Connection,
    scope: &str,
    conversation_id: &str,
    content: &str,
) -> rusqlite::Result<MemoryRecord> {
    let previous_updated_at: i64 = conn.query_row(
        "SELECT COALESCE(MAX(updated_at), 0) FROM agent_memories WHERE scope = ?1 AND conversation_id = ?2",
        params![scope, conversation_id],
        |row| row.get(0),
    )?;
    let updated_at = now().max(previous_updated_at.saturating_add(1));
    conn.execute(
        "INSERT INTO agent_memories(scope, conversation_id, content, updated_at) VALUES(?1, ?2, ?3, ?4)
         ON CONFLICT(scope, conversation_id) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at",
        params![scope, conversation_id, content, updated_at],
    )?;
    Ok(MemoryRecord {
        content: content.to_string(),
        updated_at,
    })
}

pub fn list_memories(conn: &Connection) -> rusqlite::Result<Vec<MemoryEntry>> {
    let mut stmt = conn.prepare(
        "SELECT id, scope, conversation_id, conversation_title, content, updated_at FROM (
             SELECT 'legacy:' || m.scope || ':' || m.conversation_id AS id,
                    m.scope, m.conversation_id, c.title AS conversation_title, m.content, m.updated_at
             FROM agent_memories m
             LEFT JOIN conversations c ON m.scope = 'team_chat' AND c.id = m.conversation_id
             WHERE m.scope IN ('global', 'team_chat')
             UNION ALL
             SELECT i.id, i.scope, i.conversation_id, c.title AS conversation_title, i.content, i.updated_at
             FROM agent_memory_items i
             LEFT JOIN conversations c ON i.scope = 'team_chat' AND c.id = i.conversation_id
             WHERE i.scope IN ('global', 'team_chat')
         ) ORDER BY CASE scope WHEN 'global' THEN 0 ELSE 1 END, updated_at DESC, id",
    )?;
    let memories = stmt
        .query_map([], |row| {
            Ok(MemoryEntry {
                id: row.get(0)?,
                scope: row.get(1)?,
                conversation_id: row.get(2)?,
                conversation_title: row.get(3)?,
                content: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?
        .collect();
    memories
}

pub fn save_memory_item(
    conn: &Connection,
    scope: &str,
    conversation_id: &str,
    content: &str,
) -> rusqlite::Result<MemoryEntry> {
    if let Some(existing_id) = conn
        .query_row(
            "SELECT id FROM agent_memory_items WHERE scope = ?1 AND conversation_id = ?2 AND content = ?3 LIMIT 1",
            params![scope, conversation_id, content],
            |row| row.get::<_, String>(0),
        )
        .optional()?
    {
        let updated_at = now();
        conn.execute(
            "UPDATE agent_memory_items SET updated_at = ?1 WHERE id = ?2",
            params![updated_at, existing_id],
        )?;
        return Ok(MemoryEntry {
            id: existing_id,
            scope: scope.to_string(),
            conversation_id: conversation_id.to_string(),
            conversation_title: None,
            content: content.to_string(),
            updated_at,
        });
    }
    let id = uuid::Uuid::new_v4().to_string();
    let updated_at = now();
    conn.execute(
        "INSERT INTO agent_memory_items(id, scope, conversation_id, content, created_at, updated_at) VALUES(?1, ?2, ?3, ?4, ?5, ?5)",
        params![id, scope, conversation_id, content, updated_at],
    )?;
    Ok(MemoryEntry {
        id,
        scope: scope.to_string(),
        conversation_id: conversation_id.to_string(),
        conversation_title: None,
        content: content.to_string(),
        updated_at,
    })
}

pub fn update_memory_item(
    conn: &Connection,
    id: &str,
    scope: &str,
    conversation_id: &str,
    content: &str,
) -> rusqlite::Result<bool> {
    Ok(conn.execute(
        "UPDATE agent_memory_items SET content = ?1, updated_at = ?2 WHERE id = ?3 AND scope = ?4 AND conversation_id = ?5",
        params![content, now(), id, scope, conversation_id],
    )? > 0)
}

pub fn delete_memory_item(
    conn: &Connection,
    id: &str,
    scope: &str,
    conversation_id: &str,
) -> rusqlite::Result<bool> {
    Ok(conn.execute(
        "DELETE FROM agent_memory_items WHERE id = ?1 AND scope = ?2 AND conversation_id = ?3",
        params![id, scope, conversation_id],
    )? > 0)
}

pub fn delete_memory(
    conn: &Connection,
    scope: &str,
    conversation_id: &str,
) -> rusqlite::Result<bool> {
    Ok(conn.execute(
        "DELETE FROM agent_memories WHERE scope = ?1 AND conversation_id = ?2",
        params![scope, conversation_id],
    )? > 0)
}

pub fn messages(conn: &Connection, conversation_id: &str) -> rusqlite::Result<Vec<Message>> {
    let mut stmt = conn.prepare(
        "SELECT id, conversation_id, role, content, created_at, meta FROM messages
         WHERE conversation_id = ?1 ORDER BY created_at ASC, rowid ASC",
    )?;
    let rows = stmt
        .query_map(params![conversation_id], |r| {
            Ok(Message {
                id: r.get(0)?,
                conversation_id: r.get(1)?,
                role: r.get(2)?,
                content: r.get(3)?,
                created_at: r.get(4)?,
                meta: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Mark user messages that never received an assistant reply. A failed or
/// abandoned turn must not stay in the model history as a pending instruction.
pub fn mark_unanswered_user_messages(
    conn: &Connection,
    conversation_id: &str,
) -> rusqlite::Result<usize> {
    conn.execute(
        "UPDATE messages
         SET meta = CASE
             WHEN meta IS NULL OR trim(meta) = '' THEN '{\"failed\":true,\"failure_reason\":\"The previous attempt did not receive a reply.\"}'
             WHEN json_valid(meta) THEN json_set(
                 meta,
                 '$.failed', json('true'),
                 '$.failure_reason', coalesce(json_extract(meta, '$.failure_reason'), 'The previous attempt did not receive a reply.')
             )
             ELSE meta
           END
         WHERE conversation_id = ?1
           AND role = 'user'
           AND NOT EXISTS (
             SELECT 1 FROM messages reply
             WHERE reply.conversation_id = messages.conversation_id
               AND reply.role = 'assistant'
               AND reply.rowid > messages.rowid
           )",
        params![conversation_id],
    )
}

pub fn mark_message_failed(conn: &Connection, message_id: &str) -> rusqlite::Result<usize> {
    mark_message_failed_with_reason(conn, message_id, None)
}

pub fn mark_message_failed_with_reason(
    conn: &Connection,
    message_id: &str,
    reason: Option<&str>,
) -> rusqlite::Result<usize> {
    conn.execute(
        "UPDATE messages
         SET meta = CASE
             WHEN meta IS NULL OR trim(meta) = '' THEN json_object('failed', json('true'), 'failure_reason', ?2)
             WHEN json_valid(meta) THEN json_set(meta, '$.failed', json('true'), '$.failure_reason', coalesce(?2, json_extract(meta, '$.failure_reason')))
             ELSE meta
           END
         WHERE id = ?1 AND role = 'user'",
        params![message_id, reason],
    )
}

pub fn mark_message_memory_saved(conn: &Connection, message_id: &str) -> rusqlite::Result<usize> {
    conn.execute(
        "UPDATE messages SET meta = json_set(CASE WHEN json_valid(meta) THEN meta ELSE '{}' END, '$.memory_saved', json('true')) WHERE id = ?1",
        [message_id],
    )
}

pub fn mark_latest_message_memory_saved(
    conn: &Connection,
    conversation_id: &str,
    content: &str,
) -> rusqlite::Result<Option<String>> {
    let message_id = conn
        .query_row(
            "SELECT id FROM messages WHERE conversation_id = ?1 AND role = 'assistant' AND content = ?2 ORDER BY rowid DESC LIMIT 1",
            params![conversation_id, content],
            |row| row.get::<_, String>(0),
        )
        .optional()?;
    if let Some(message_id) = message_id {
        mark_message_memory_saved(conn, &message_id)?;
        Ok(Some(message_id))
    } else {
        Ok(None)
    }
}

pub fn add_message(
    conn: &Connection,
    conversation_id: &str,
    role: &str,
    content: &str,
    meta: Option<&str>,
) -> rusqlite::Result<Message> {
    let id = uuid::Uuid::new_v4().to_string();
    let t = now();
    conn.execute(
        "INSERT INTO messages(id, conversation_id, role, content, created_at, meta) VALUES(?1,?2,?3,?4,?5,?6)",
        params![id, conversation_id, role, content, t, meta],
    )?;
    conn.execute(
        "UPDATE conversations SET updated_at = ?1 WHERE id = ?2",
        params![t, conversation_id],
    )?;
    Ok(Message {
        id,
        conversation_id: conversation_id.to_string(),
        role: role.to_string(),
        content: content.to_string(),
        created_at: t,
        meta: meta.map(|s| s.to_string()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn conversation_list_includes_the_latest_assistant_reply() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "CREATE TABLE conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                model TEXT,
                system_prompt TEXT,
                workspace TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                meta TEXT
             );
             CREATE TABLE messages (
                id TEXT PRIMARY KEY,
                conversation_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                meta TEXT
             );
             CREATE TABLE team_runs (conversation_id TEXT NOT NULL);
             CREATE TABLE team_chat_settings (conversation_id TEXT PRIMARY KEY, icon TEXT, color TEXT);
             INSERT INTO conversations(id, title, created_at, updated_at)
                VALUES('chat-1', 'A Agent', 1, 3);
             INSERT INTO messages(id, conversation_id, role, content, created_at) VALUES
                ('user-1', 'chat-1', 'user', 'Question', 1),
                ('reply-1', 'chat-1', 'assistant', 'Earlier answer', 2),
                ('reply-2', 'chat-1', 'assistant', 'Latest answer', 3);",
        )
        .unwrap();

        let all = list_conversations(&conn, None).unwrap();
        assert_eq!(all[0].last_reply.as_deref(), Some("Latest answer"));

        let search = list_conversations(&conn, Some("Question")).unwrap();
        assert_eq!(search[0].last_reply.as_deref(), Some("Latest answer"));
    }
}
