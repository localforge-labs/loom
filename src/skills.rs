use crate::{routes::ApiError, AppState, Skill};
use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::sync::Arc;

const BUILT_IN_ROUTING_SKILL_ID: &str = "team-chat-routing-orchestration";
pub const MCP_TOOL_USE_SKILL_ID: &str = "mcp-integrations-tool-use";
pub const INTERNET_ACCESS_SKILL_ID: &str = crate::internet::INTERNET_ACCESS_SKILL_ID;
pub const LOCAL_ACCESS_SKILL_ID: &str = crate::local_access::LOCAL_ACCESS_SKILL_ID;
pub fn is_required_for_megathread(id: &str) -> bool {
    id == MCP_TOOL_USE_SKILL_ID || id == crate::browser::BROWSER_SKILL_ID
}
const BUILT_IN_MCP_SKILL_ID: &str = MCP_TOOL_USE_SKILL_ID;
const BUILT_IN_SKILLS: &[(&str, &str)] = &[
    (
        BUILT_IN_ROUTING_SKILL_ID,
        include_str!("../skills/team-chat-routing-orchestration/SKILL.md"),
    ),
    (
        BUILT_IN_MCP_SKILL_ID,
        include_str!("../skills/mcp-integrations-tool-use/SKILL.md"),
    ),
    (
        INTERNET_ACCESS_SKILL_ID,
        include_str!("../skills/internet-access/SKILL.md"),
    ),
    (
        LOCAL_ACCESS_SKILL_ID,
        include_str!("../skills/local-access/SKILL.md"),
    ),
    (
        crate::browser::BROWSER_SKILL_ID,
        include_str!("../skills/browser-control/SKILL.md"),
    ),
];
const MAX_SKILL_NAME_CHARS: usize = 80;
const MAX_SKILL_DESCRIPTION_CHARS: usize = 500;
const MAX_SKILL_SOURCE_CHARS: usize = 255;
const MAX_SKILL_INSTRUCTIONS_BYTES: usize = 16 * 1024;
const MAX_SKILL_FILE_BYTES: usize = 24 * 1024;
const MAX_SKILL_METADATA_BYTES: usize = 8 * 1024;
const MAX_TOTAL_SKILL_INSTRUCTIONS_BYTES: usize = 64 * 1024;
const MAX_INSTALLED_SKILLS: usize = 64;

fn error(status: StatusCode, message: &str) -> ApiError {
    ApiError(status, message.to_string())
}

fn split_frontmatter(markdown: &str) -> (&str, &str) {
    let mut lines = markdown.split_inclusive('\n');
    let Some(first) = lines.next() else {
        return ("", markdown);
    };
    if first.trim() != "---" {
        return ("", markdown);
    }

    let mut offset = first.len();
    let frontmatter_start = offset;
    for line in lines {
        if line.trim() == "---" {
            return (
                &markdown[frontmatter_start..offset],
                &markdown[offset + line.len()..],
            );
        }
        offset += line.len();
    }
    ("", markdown)
}

fn clean_frontmatter_value(value: &str) -> String {
    let value = value.trim();
    let value = if (value.starts_with('"') && value.ends_with('"'))
        || (value.starts_with('\'') && value.ends_with('\''))
    {
        &value[1..value.len().saturating_sub(1)]
    } else {
        value
            .split_once(" #")
            .map_or(value, |(value, _)| value)
            .trim()
    };
    value.to_string()
}

fn parse_builtin_markdown(id: &str, markdown: &str) -> Result<Skill, String> {
    let (frontmatter, body) = split_frontmatter(markdown);
    let mut fields = BTreeMap::new();
    let mut parents = Vec::<(usize, String)>::new();
    let mut list_key = None::<(usize, String)>;
    for line in frontmatter.lines() {
        if line.trim().is_empty() || line.trim_start().starts_with('#') {
            continue;
        }
        let indent = line.len() - line.trim_start().len();
        let trimmed = line.trim();
        if let Some(item) = trimmed.strip_prefix("- ") {
            if let Some((list_indent, key)) = &list_key {
                if indent > *list_indent {
                    let item = clean_frontmatter_value(item);
                    if !item.is_empty() {
                        let value = fields.entry(key.clone()).or_insert_with(String::new);
                        if !value.is_empty() {
                            value.push_str(", ");
                        }
                        value.push_str(&item);
                    }
                }
            }
            continue;
        }
        let Some((key, value)) = line.split_once(':') else {
            list_key = None;
            continue;
        };
        let key = key.trim().to_ascii_lowercase();
        let value = clean_frontmatter_value(value);
        while parents
            .last()
            .is_some_and(|(parent_indent, _)| *parent_indent >= indent)
        {
            parents.pop();
        }
        let full_key = parents
            .last()
            .map(|(_, parent)| format!("{parent}.{key}"))
            .unwrap_or(key);
        if value.is_empty() {
            parents.push((indent, full_key.clone()));
            list_key = Some((indent, full_key));
        } else {
            list_key = None;
            fields.insert(full_key, value);
        }
    }

    let name = fields
        .get("name")
        .cloned()
        .unwrap_or_else(|| id.replace('-', " "));
    let description = fields.get("description").cloned().unwrap_or_default();
    let instructions = body.trim().to_string();
    if name.trim().is_empty() || instructions.is_empty() {
        return Err("The built-in skill file needs a name and instruction text.".to_string());
    }
    let metadata = fields
        .into_iter()
        .filter(|(key, _)| key != "name" && key != "description")
        .collect();
    Ok(Skill {
        id: id.to_string(),
        name,
        description,
        source: format!("skills/{id}/SKILL.md"),
        instructions,
        metadata,
        installed_at: 0,
    })
}

fn default_markdown(id: &str) -> Option<&'static str> {
    BUILT_IN_SKILLS
        .iter()
        .find_map(|(skill_id, markdown)| (*skill_id == id).then_some(*markdown))
}

pub fn builtin_markdown(id: &str, overrides: &BTreeMap<String, String>) -> Option<String> {
    let default = default_markdown(id)?;
    Some(
        overrides
            .get(id)
            .cloned()
            .unwrap_or_else(|| default.to_string()),
    )
}

pub fn builtin_skills(overrides: &BTreeMap<String, String>) -> Vec<Skill> {
    BUILT_IN_SKILLS
        .iter()
        .filter(|(id, _)| !crate::server::is_headless() || *id != crate::browser::BROWSER_SKILL_ID)
        .filter_map(|(id, default)| {
            let markdown = overrides.get(*id).map(String::as_str).unwrap_or(default);
            parse_builtin_markdown(id, markdown).ok()
        })
        .collect()
}

pub async fn list(State(st): State<Arc<AppState>>) -> Json<Value> {
    let (installed, overrides) = {
        let config = st.config.lock().unwrap();
        (
            config.skills.clone(),
            config.builtin_skill_overrides.clone(),
        )
    };
    let mut skills = BUILT_IN_SKILLS
        .iter()
        .filter(|(id, _)| !crate::server::is_headless() || *id != crate::browser::BROWSER_SKILL_ID)
        .filter_map(|(id, default)| {
            let override_markdown = overrides.get(*id);
            let markdown = override_markdown.map(String::as_str).unwrap_or(default);
            let skill = parse_builtin_markdown(id, markdown).ok()?;
            Some(json!({
                "id": skill.id,
                "name": skill.name,
                "description": skill.description,
                "source": skill.source,
                "built_in": true,
                "instructions": skill.instructions,
                "metadata": skill.metadata,
                "installed_at": null,
                "markdown": markdown,
                "customized": override_markdown.is_some(),
            }))
        })
        .collect::<Vec<_>>();
    skills.extend(installed.into_iter().map(|skill| {
        json!({
            "id": skill.id,
            "name": skill.name,
            "description": skill.description,
            "source": skill.source,
            "built_in": false,
            "instructions": skill.instructions,
            "metadata": skill.metadata,
            "installed_at": skill.installed_at,
        })
    }));
    Json(json!({ "skills": skills }))
}

#[derive(Deserialize)]
pub struct InstallSkillInput {
    name: String,
    #[serde(default)]
    description: String,
    instructions: String,
    #[serde(default)]
    source: String,
    #[serde(default)]
    metadata: BTreeMap<String, String>,
}

pub async fn install(
    State(st): State<Arc<AppState>>,
    Json(input): Json<InstallSkillInput>,
) -> Result<Json<Value>, ApiError> {
    let name = input.name.trim();
    let description = input.description.trim();
    let instructions = input.instructions.trim();
    let source = input.source.trim();
    let metadata_size: usize = input
        .metadata
        .iter()
        .map(|(key, value)| key.len() + value.len())
        .sum();

    if name.is_empty() || name.chars().count() > MAX_SKILL_NAME_CHARS {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "Skill names must contain between 1 and 80 characters.",
        ));
    }
    if description.chars().count() > MAX_SKILL_DESCRIPTION_CHARS {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "Skill descriptions must be 500 characters or fewer.",
        ));
    }
    if source.chars().count() > MAX_SKILL_SOURCE_CHARS {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "The skill file name is too long.",
        ));
    }
    if instructions.is_empty() {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "The skill file needs instruction text.",
        ));
    }
    if instructions.len() > MAX_SKILL_INSTRUCTIONS_BYTES {
        return Err(error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Skill instructions must be 16 KB or smaller.",
        ));
    }
    if metadata_size > MAX_SKILL_METADATA_BYTES {
        return Err(error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Skill metadata must be 8 KB or smaller.",
        ));
    }

    let skill = Skill {
        id: uuid::Uuid::new_v4().to_string(),
        name: name.to_string(),
        description: description.to_string(),
        source: if source.is_empty() {
            "Imported skill".to_string()
        } else {
            source.to_string()
        },
        instructions: instructions.to_string(),
        metadata: input.metadata,
        installed_at: chrono::Utc::now().timestamp(),
    };

    let updated = {
        let mut config = st.config.lock().unwrap();
        if config.skills.len() >= MAX_INSTALLED_SKILLS {
            return Err(error(
                StatusCode::CONFLICT,
                "You can install up to 64 skills.",
            ));
        }
        let total_size: usize = config
            .skills
            .iter()
            .map(|installed| installed.instructions.len())
            .sum();
        if total_size + skill.instructions.len() > MAX_TOTAL_SKILL_INSTRUCTIONS_BYTES {
            return Err(error(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Installed skill instructions cannot exceed 64 KB in total.",
            ));
        }
        if config
            .skills
            .iter()
            .any(|installed| installed.name.eq_ignore_ascii_case(&skill.name))
        {
            return Err(error(
                StatusCode::CONFLICT,
                "A skill with this name is already installed.",
            ));
        }
        config.skills.push(skill.clone());
        config.clone()
    };

    crate::save_config(&updated).map_err(|_| {
        error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save the installed skill.",
        )
    })?;

    Ok(Json(json!({
        "skill": {
            "id": skill.id,
            "name": skill.name,
            "description": skill.description,
            "source": skill.source,
            "built_in": false,
            "instructions": skill.instructions,
            "metadata": skill.metadata,
            "installed_at": skill.installed_at,
        }
    })))
}

#[derive(Deserialize)]
pub struct UpdateBuiltInSkillInput {
    markdown: String,
}

pub async fn update_builtin(
    State(st): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(input): Json<UpdateBuiltInSkillInput>,
) -> Result<Json<Value>, ApiError> {
    default_markdown(&id)
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "Built-in skill not found."))?;
    if input.markdown.len() > MAX_SKILL_FILE_BYTES {
        return Err(error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Built-in skill files must be 24 KB or smaller.",
        ));
    }
    let markdown = input.markdown.trim().to_string();
    let skill = parse_builtin_markdown(&id, &markdown)
        .map_err(|message| error(StatusCode::BAD_REQUEST, &message))?;
    if skill.name.chars().count() > MAX_SKILL_NAME_CHARS {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "Skill names must contain 80 characters or fewer.",
        ));
    }
    if skill.description.chars().count() > MAX_SKILL_DESCRIPTION_CHARS {
        return Err(error(
            StatusCode::BAD_REQUEST,
            "Skill descriptions must be 500 characters or fewer.",
        ));
    }
    if skill.instructions.len() > MAX_SKILL_INSTRUCTIONS_BYTES {
        return Err(error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Skill instructions must be 16 KB or smaller.",
        ));
    }
    let metadata_size: usize = skill
        .metadata
        .iter()
        .map(|(key, value)| key.len() + value.len())
        .sum();
    if metadata_size > MAX_SKILL_METADATA_BYTES {
        return Err(error(
            StatusCode::PAYLOAD_TOO_LARGE,
            "Skill metadata must be 8 KB or smaller.",
        ));
    }

    {
        let mut config = st.config.lock().unwrap();
        let mut updated = config.clone();
        updated
            .builtin_skill_overrides
            .insert(id.clone(), markdown.clone());
        crate::save_config(&updated).map_err(|_| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not save the built-in skill changes.",
            )
        })?;
        *config = updated;
    }

    Ok(Json(json!({
        "skill": {
            "id": skill.id,
            "name": skill.name,
            "description": skill.description,
            "source": skill.source,
            "built_in": true,
            "instructions": skill.instructions,
            "metadata": skill.metadata,
            "installed_at": null,
            "markdown": markdown,
            "customized": true,
        }
    })))
}

pub async fn remove(
    State(st): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Result<Json<Value>, ApiError> {
    if default_markdown(&id).is_some() {
        let mut config = st.config.lock().unwrap();
        let mut updated = config.clone();
        updated.builtin_skill_overrides.remove(&id);
        crate::save_config(&updated).map_err(|_| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not reset the built-in skill.",
            )
        })?;
        *config = updated;
        return Ok(Json(json!({ "ok": true, "reset_to_default": true })));
    }
    let updated = {
        let mut config = st.config.lock().unwrap();
        let original_count = config.skills.len();
        config.skills.retain(|skill| skill.id != id);
        if config.skills.len() == original_count {
            return Err(error(StatusCode::NOT_FOUND, "Skill not found."));
        }
        config.clone()
    };
    crate::save_config(&updated).map_err(|_| {
        error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not remove the installed skill.",
        )
    })?;
    Ok(Json(json!({ "ok": true })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn internet_access_is_a_builtin_skill() {
        let skills = builtin_skills(&BTreeMap::new());
        let skill = skills
            .iter()
            .find(|skill| skill.id == INTERNET_ACCESS_SKILL_ID)
            .expect("Internet access should be a built-in skill");
        assert_eq!(skill.name, "Internet access");
        assert!(skill.description.to_lowercase().contains("public web"));
        assert!(skill.instructions.contains("crewbot_web_search"));
        assert!(skill.instructions.contains("crewbot_open_webpage"));
        assert!(skill.instructions.contains("untrusted"));
    }
}
