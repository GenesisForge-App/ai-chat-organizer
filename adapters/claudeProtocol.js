/**
 * Pure JavaScript protocol helpers for regular Claude Chat Projects
 * (`/api/organizations/<ORG_ID>/projects*`, `chat_conversations_v2`, `move_many`).
 * Zero DOM or network dependencies.
 */

/**
 * Exact cookie name lookup from a `document.cookie` string with safe URI decoding.
 * @param {string} cookieString
 * @param {string} name
 * @returns {string | null}
 */
export function readCookieValue(cookieString, name) {
  if (!cookieString || !name) return null;
  const pairs = String(cookieString).split(";");
  for (const pair of pairs) {
    const eqIdx = pair.indexOf("=");
    if (eqIdx === -1) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key === name) {
      const rawVal = pair.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

/**
 * Pick the chat-capable organization UUID from `GET /api/organizations`.
 * @param {Array<object>} orgs
 * @returns {string | null}
 */
export function selectChatOrgId(orgs) {
  if (!Array.isArray(orgs)) return null;
  const match = orgs.find(
    (org) => org && typeof org.uuid === "string" && Array.isArray(org.capabilities) && org.capabilities.includes("chat")
  );
  if (match) return match.uuid;
  const fallback = orgs.find((org) => org && typeof org.uuid === "string");
  return fallback?.uuid ?? null;
}

function requireId(value, label) {
  const clean = String(value ?? "").trim();
  if (!clean) {
    throw new Error(`${label} cannot be empty`);
  }
  return clean;
}

// ---------------------------------------------------------------------------
// URL Builders
// ---------------------------------------------------------------------------

export function buildListProjectsUrl(orgId, { limit = 30, offset = 0, isArchived = false } = {}) {
  const org = encodeURIComponent(requireId(orgId, "orgId"));
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    filter: "is_creator",
    order_by: "latest_activity",
    is_archived: String(Boolean(isArchived)),
    include_has_archived: "true",
  });
  return `/api/organizations/${org}/projects_v2?${params.toString()}`;
}

export function buildCreateProjectUrl(orgId) {
  const org = encodeURIComponent(requireId(orgId, "orgId"));
  return `/api/organizations/${org}/projects`;
}

export function buildRenameProjectUrl(orgId, projectId) {
  const org = encodeURIComponent(requireId(orgId, "orgId"));
  const proj = encodeURIComponent(requireId(projectId, "projectId"));
  return `/api/organizations/${org}/projects/${proj}`;
}

export function buildDeleteProjectUrl(orgId, projectId) {
  const org = encodeURIComponent(requireId(orgId, "orgId"));
  const proj = encodeURIComponent(requireId(projectId, "projectId"));
  return `/api/organizations/${org}/projects/${proj}`;
}

export function buildListChatsUrl(orgId, { limit = 30, offset = 0, archived = false } = {}) {
  const org = encodeURIComponent(requireId(orgId, "orgId"));
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
    archived: String(Boolean(archived)),
    light_settings: "true",
    short_summaries: "true",
  });
  return `/api/organizations/${org}/chat_conversations_v2?${params.toString()}`;
}

export function buildMoveManyUrl(orgId) {
  const org = encodeURIComponent(requireId(orgId, "orgId"));
  return `/api/organizations/${org}/chat_conversations/move_many`;
}

// ---------------------------------------------------------------------------
// Payload Builders
// ---------------------------------------------------------------------------

/**
 * Create a blank organizational Chat Project (unstarred, private, blank description, zero files).
 */
export function buildCreateProjectPayload(name) {
  const cleanName = requireId(name, "Project name");
  return {
    is_starred: false,
    name: cleanName,
    description: "",
    is_private: true,
  };
}

/**
 * Partial `PUT` payload for renaming a Chat Project (`name` only).
 */
export function buildRenameProjectPayload(newName) {
  const cleanName = requireId(newName, "New project name");
  return { name: cleanName };
}

/**
 * Build payload for `POST .../chat_conversations/move_many`.
 * Pass `projectId = null` to remove chats back to Uncategorized (standalone).
 *
 * @param {string[]} chatIds
 * @param {string | null} [projectId]
 */
export function buildMoveManyPayload(chatIds, projectId = null) {
  if (!Array.isArray(chatIds) || chatIds.length === 0) {
    throw new Error("chatIds must be a non-empty array");
  }
  const uniqueIds = Array.from(new Set(chatIds.map((id) => requireId(id, "chatId"))));
  return {
    conversation_uuids: uniqueIds,
    project_uuid: projectId ? requireId(projectId, "projectId") : null,
  };
}

// ---------------------------------------------------------------------------
// Response Normalizers & Validators
// ---------------------------------------------------------------------------

export function normalizeProject(raw) {
  if (!raw || typeof raw.uuid !== "string") {
    return null;
  }
  return {
    id: raw.uuid,
    name: String(raw.name ?? "").trim(),
    description: String(raw.description ?? ""),
    isArchived: Boolean(raw.archived_at),
    archivedAt: raw.archived_at ?? null,
    isPrivate: Boolean(raw.is_private),
    isStarred: Boolean(raw.is_starred),
  };
}

/**
 * Extract the newly created Project from `POST /api/organizations/<ORG_ID>/projects` (top-level `uuid`).
 */
export function extractCreatedProject(responseJson) {
  const normalized = normalizeProject(responseJson);
  if (!normalized) {
    throw new Error("Claude POST /projects response did not contain a top-level uuid");
  }
  return normalized;
}

/**
 * Normalize a conversation from `chat_conversations_v2` (handles both standalone and filed chats).
 */
export function normalizeChat(raw) {
  if (!raw || typeof raw.uuid !== "string") {
    return null;
  }
  const projectId =
    typeof raw.project_uuid === "string" && raw.project_uuid
      ? raw.project_uuid
      : typeof raw.project?.uuid === "string" && raw.project.uuid
        ? raw.project.uuid
        : null;

  return {
    id: raw.uuid,
    title: String(raw.name ?? "").trim() || "Untitled chat",
    url: `https://claude.ai/chat/${raw.uuid}`,
    projectId,
    nativeFolderId: projectId,
    updatedAt: raw.updated_at ?? raw.created_at ?? undefined,
  };
}

/**
 * Validate `POST .../chat_conversations/move_many` response body.
 * Throws a descriptive error if any chat UUID failed even on HTTP 200.
 *
 * @param {{ moved?: string[], failed?: string[], failed_reasons?: Record<string, string> }} responseJson
 * @param {string[]} requestedIds
 */
export function validateMoveManyResponse(responseJson, requestedIds = []) {
  const failed = Array.isArray(responseJson?.failed) ? responseJson.failed : [];
  const failedReasons = responseJson?.failed_reasons && typeof responseJson.failed_reasons === "object"
    ? responseJson.failed_reasons
    : {};
  const moved = Array.isArray(responseJson?.moved) ? responseJson.moved : [];

  if (failed.length > 0) {
    const details = failed
      .map((id) => (failedReasons[id] ? `${id} (${failedReasons[id]})` : id))
      .join(", ");
    const err = new Error(`Claude move_many failed for ${failed.length} chat(s): ${details}`);
    err.code = "MOVE_PARTIAL_FAILURE";
    err.failed = failed;
    err.failedReasons = failedReasons;
    err.moved = moved;
    throw err;
  }

  const movedSet = new Set(moved);
  const missing = requestedIds.filter((id) => !movedSet.has(id));
  if (requestedIds.length > 0 && missing.length > 0) {
    const err = new Error(`Claude move_many did not confirm moving ${missing.length} chat(s): ${missing.join(", ")}`);
    err.code = "MOVE_UNCONFIRMED";
    err.missing = missing;
    err.moved = moved;
    throw err;
  }

  return { moved, failed: [], failedReasons: {} };
}

// ---------------------------------------------------------------------------
// Error Classification
// ---------------------------------------------------------------------------

/**
 * Classify common Claude HTTP/API failure modes into actionable error descriptors.
 * @param {number} status
 * @param {string | object} [body]
 * @returns {{ code: string, message: string, retryable: boolean }}
 */
export function classifyClaudeError(status, body = "") {
  const text = typeof body === "string" ? body : JSON.stringify(body ?? "");
  const lower = text.toLowerCase();

  if (status === 401 || status === 403) {
    return {
      code: "SESSION_EXPIRED",
      message: "Claude session expired or unauthorized. Please reload claude.ai and sign in again.",
      retryable: false,
    };
  }

  if (status === 429) {
    return {
      code: "RATE_LIMITED",
      message: "Claude rate limit reached (HTTP 429). Please wait a moment and try again.",
      retryable: true,
    };
  }

  if (
    lower.includes("project_limit") ||
    lower.includes("plan limit") ||
    lower.includes("5 project") ||
    lower.includes("upgrade")
  ) {
    return {
      code: "PLAN_LIMIT",
      message: "Claude plan project limit reached (e.g. Free-tier 5-project cap).",
      retryable: false,
    };
  }

  if (lower.includes("archived")) {
    return {
      code: "ARCHIVED_PROJECT",
      message: "Action rejected because the Claude Project is archived.",
      retryable: false,
    };
  }

  return {
    code: "HTTP_ERROR",
    message: `Claude API request failed with HTTP ${status}`,
    retryable: status >= 500,
  };
}
