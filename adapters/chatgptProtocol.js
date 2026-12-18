/**
 * Pure JavaScript protocol helpers for ChatGPT (`https://chatgpt.com`) Projects
 * (`/backend-api/projects`, `/backend-api/gizmos/snorlax/sidebar`, `/backend-api/conversation/<id>`).
 * Wire details: `docs/endpoints-chatgpt.md`. Zero DOM or network dependencies.
 */

export const PROJECT_ID_PREFIX = "g-p-";

function requireValue(value, label) {
  const clean = String(value ?? "").trim();
  if (!clean) {
    throw new Error(`${label} cannot be empty`);
  }
  return clean;
}

function requireProjectId(value, label = "projectId") {
  const clean = requireValue(value, label);
  if (!clean.startsWith(PROJECT_ID_PREFIX)) {
    throw new Error(`${label} must be a Project id starting with "${PROJECT_ID_PREFIX}" (got a Custom GPT id?)`);
  }
  return clean;
}

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

/**
 * Extract `{ accessToken, accountId }` from `GET /api/auth/session`.
 * @returns {{ accessToken: string, accountId: string | null } | null}
 */
export function extractSessionAuth(session) {
  const accessToken = typeof session?.accessToken === "string" ? session.accessToken : "";
  if (!accessToken) return null;
  const accountId = typeof session?.account?.id === "string" && session.account.id ? session.account.id : null;
  return { accessToken, accountId };
}

/**
 * @param {{ accessToken: string, accountId?: string | null }} auth
 */
export function buildChatGPTHeaders({ accessToken, accountId } = {}) {
  const token = requireValue(accessToken, "accessToken");
  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
  if (accountId) {
    headers["ChatGPT-Account-ID"] = String(accountId);
  }
  return headers;
}

// ---------------------------------------------------------------------------
// URL builders (same-origin, relative)
// ---------------------------------------------------------------------------

export function buildSessionUrl() {
  return "/api/auth/session";
}

export function buildListChatsUrl({ offset = 0, limit = 20 } = {}) {
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(limit),
    order: "updated",
    is_archived: "false",
    is_starred: "false",
    exclude_conversation_origin: "tpp",
    expand: "false",
    hide_snorlax: "false",
  });
  return `/backend-api/conversations?${params.toString()}`;
}

export function buildListProjectsUrl({ cursor = null, limit = 20 } = {}) {
  const params = new URLSearchParams({
    conversations_per_gizmo: "5",
    limit: String(limit),
    owned_only: "false",
    include_local_thread_placeholders: "true",
  });
  if (cursor) params.set("cursor", String(cursor));
  return `/backend-api/gizmos/snorlax/sidebar?${params.toString()}`;
}

export function buildCreateProjectUrl() {
  return "/backend-api/projects";
}

export function buildRenameProjectUrl(projectId) {
  return `/backend-api/projects/${encodeURIComponent(requireProjectId(projectId))}`;
}

export function buildMoveChatUrl(chatId) {
  return `/backend-api/conversation/${encodeURIComponent(requireValue(chatId, "chatId"))}`;
}

export function buildDeleteProjectUrl(projectId) {
  return `/backend-api/gizmos/${encodeURIComponent(requireProjectId(projectId))}`;
}

// ---------------------------------------------------------------------------
// Payload builders
// ---------------------------------------------------------------------------

/** Blank Project: empty instructions, no emoji/theme (wire-verified 2026-12-18). */
export function buildCreateProjectPayload(name) {
  return {
    emoji: null,
    instructions: "",
    memory_scope: "unset",
    name: requireValue(name, "Project name"),
    theme: null,
  };
}

/**
 * Capture the fields a rename must resend. A name-only PATCH is rejected (HTTP 422) and
 * `instructions: ""` would wipe a real Project's custom instructions.
 * @returns {{ instructions: string, emoji: string | null, theme: string | null } | null}
 */
export function extractProjectMeta(item) {
  const gizmo = item?.gizmo?.gizmo;
  if (!gizmo || typeof gizmo.instructions !== "string") return null;
  return {
    instructions: gizmo.instructions,
    emoji: gizmo.display?.emoji ?? null,
    theme: gizmo.display?.theme ?? null,
  };
}

/**
 * Full-object rename body (wire-verified): `{ emoji, instructions, name, theme }`.
 * Refuses when cached metadata is missing rather than risk erasing instructions.
 */
export function buildRenameProjectPayload(newName, meta) {
  if (!meta || typeof meta.instructions !== "string") {
    throw new Error("Cannot rename Project: its current instructions/settings are not cached. Refresh and retry.");
  }
  return {
    emoji: meta.emoji ?? null,
    instructions: meta.instructions,
    name: requireValue(newName, "Project name"),
    theme: meta.theme ?? null,
  };
}

/**
 * Move or reassign (`"g-p-..."`), or remove back to standalone (`null` / `""` → `""`).
 * Wire-verified: removal sends an empty string, not `null`. Custom GPT ids are refused.
 */
export function buildMoveChatPayload(projectId) {
  if (projectId === null || projectId === undefined || projectId === "") {
    return { gizmo_id: "" };
  }
  return { gizmo_id: requireProjectId(projectId) };
}

// ---------------------------------------------------------------------------
// Normalizers
// ---------------------------------------------------------------------------

function isProjectGizmoId(id) {
  return typeof id === "string" && id.startsWith(PROJECT_ID_PREFIX);
}

/** Exact chat URL: `/c/<id>` standalone, `/g/g-p-<id>/c/<id>` inside a Project. */
export function buildChatUrl(chatId, projectId = null) {
  return projectId
    ? `https://chatgpt.com/g/${projectId}/c/${chatId}`
    : `https://chatgpt.com/c/${chatId}`;
}

/** Custom GPT ids (`g-...` without `g-p-`) are treated as standalone. */
export function normalizeChat(raw) {
  if (!raw || typeof raw.id !== "string" || !raw.id) {
    return null;
  }
  const projectId = isProjectGizmoId(raw.gizmo_id) ? raw.gizmo_id : null;
  return {
    id: raw.id,
    title: String(raw.title ?? "").trim() || "Untitled chat",
    url: buildChatUrl(raw.id, projectId),
    projectId,
    nativeFolderId: projectId,
    updatedAt: raw.update_time ?? raw.create_time ?? undefined,
  };
}

/**
 * Only `snorlax` Projects (`g-p-` ids) are returned; Custom GPTs are skipped.
 * Id: `items[].gizmo.gizmo.id`, name: `items[].gizmo.gizmo.display.name`.
 */
export function normalizeProject(item) {
  const gizmo = item?.gizmo?.gizmo;
  if (!gizmo || !isProjectGizmoId(gizmo.id)) return null;
  if (gizmo.gizmo_type !== undefined && gizmo.gizmo_type !== "snorlax") return null;
  return {
    id: gizmo.id,
    name: String(gizmo.display?.name ?? "").trim() || "Untitled project",
    isArchived: Boolean(gizmo.is_archived),
  };
}

/** `POST /backend-api/projects` response: id at `resource.gizmo.id`. */
export function extractCreatedProject(response) {
  const gizmo = response?.resource?.gizmo;
  if (!gizmo || !isProjectGizmoId(gizmo.id)) {
    throw new Error("ChatGPT create-project response did not contain resource.gizmo.id");
  }
  return {
    id: gizmo.id,
    name: String(gizmo.display?.name ?? "").trim() || "Untitled project",
    isArchived: Boolean(gizmo.is_archived),
  };
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

/**
 * Offset pagination for `GET /backend-api/conversations`.
 * Returns the next offset, or `null` when finished.
 */
export function nextChatOffset(response, currentOffset, limit) {
  const items = Array.isArray(response?.items) ? response.items : [];
  if (items.length === 0) return null;
  const next = currentOffset + items.length;
  const total = typeof response?.total === "number" ? response.total : null;
  if (total !== null && next >= total) return null;
  if (total === null && items.length < limit) return null;
  return next;
}

/** Cursor for `GET /backend-api/gizmos/snorlax/sidebar`; `null` on the last page. */
export function extractCursor(response) {
  const cursor = response?.cursor;
  return typeof cursor === "string" && cursor ? cursor : null;
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export function classifyChatGPTError(status, body) {
  const detail =
    typeof body === "string" ? body : typeof body?.detail === "string" ? body.detail : "";
  if (status === 401) {
    return { code: "unauthorized", retryable: true, message: "ChatGPT session expired (HTTP 401)." };
  }
  if (status === 403) {
    return { code: "forbidden", retryable: false, message: `ChatGPT request forbidden (HTTP 403)${detail ? `: ${detail}` : ""}` };
  }
  if (status === 404) {
    return { code: "not_found", retryable: false, message: "ChatGPT resource not found (HTTP 404)." };
  }
  if (status === 422) {
    return { code: "invalid_body", retryable: false, message: "ChatGPT rejected the request body (HTTP 422)." };
  }
  if (status === 429) {
    return { code: "rate_limited", retryable: true, message: "ChatGPT rate limit reached (HTTP 429). Wait and retry." };
  }
  if (status >= 500) {
    return { code: "server", retryable: true, message: `ChatGPT server error (HTTP ${status})` };
  }
  return { code: "unknown", retryable: false, message: `ChatGPT request failed (HTTP ${status})${detail ? `: ${detail}` : ""}` };
}
