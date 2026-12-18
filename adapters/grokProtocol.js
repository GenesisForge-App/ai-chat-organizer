/**
 * Pure JavaScript protocol helpers for Grok (`https://grok.com`) Projects ("workspaces").
 * Wire details: `docs/endpoints-grok.md`. Zero DOM or network dependencies.
 */

export const GROK_WORKSPACE_KIND = "WORKSPACE_KIND_UNIFIED";

function requireId(value, label) {
  const clean = String(value ?? "").trim();
  if (!clean) {
    throw new Error(`${label} cannot be empty`);
  }
  return clean;
}

function requireName(value) {
  const clean = String(value ?? "").trim();
  if (!clean) {
    throw new Error("Project name cannot be empty");
  }
  return clean;
}

function defaultUuid() {
  return globalThis.crypto.randomUUID();
}

// ---------------------------------------------------------------------------
// Headers
// ---------------------------------------------------------------------------

/**
 * @param {() => string} [uuidFn] injectable for tests
 */
export function buildGrokHeaders(uuidFn = defaultUuid) {
  return {
    "content-type": "application/json",
    "x-xai-request-id": uuidFn(),
  };
}

// ---------------------------------------------------------------------------
// URL builders (same-origin, relative)
// ---------------------------------------------------------------------------

export function buildListChatsUrl({ pageSize = 60, pageToken = null, workspaceId = null } = {}) {
  const params = new URLSearchParams({ pageSize: String(pageSize) });
  if (workspaceId) params.set("workspaceId", String(workspaceId));
  if (pageToken) params.set("pageToken", String(pageToken));
  return `/rest/app-chat/conversations?${params.toString()}`;
}

export function buildListProjectsUrl({ pageSize = 50, pageToken = null } = {}) {
  const params = new URLSearchParams({
    pageSize: String(pageSize),
    orderBy: "ORDER_BY_LAST_USE_TIME",
    kind: "WORKSPACE_KIND_ALL",
  });
  if (pageToken) params.set("pageToken", String(pageToken));
  return `/rest/workspaces?${params.toString()}`;
}

export function buildCreateProjectUrl() {
  return "/rest/workspaces";
}

export function buildRenameProjectUrl(projectId) {
  return `/rest/workspaces/${encodeURIComponent(requireId(projectId, "projectId"))}`;
}

export function buildDeleteProjectUrl(projectId) {
  return `/rest/workspaces/${encodeURIComponent(requireId(projectId, "projectId"))}`;
}

/** Add or directly reassign a chat (target Project in the path). */
export function buildAddChatUrl(projectId) {
  return `/rest/workspaces/${encodeURIComponent(requireId(projectId, "projectId"))}/conversations`;
}

export function buildRemoveChatUrl(projectId, chatId) {
  return (
    `/rest/workspaces/${encodeURIComponent(requireId(projectId, "projectId"))}` +
    `/conversations/${encodeURIComponent(requireId(chatId, "chatId"))}`
  );
}

// ---------------------------------------------------------------------------
// Payload builders
// ---------------------------------------------------------------------------

/** Blank Project: name and kind only (no instructions, no files). */
export function buildCreateProjectPayload(name) {
  return { name: requireName(name), kind: GROK_WORKSPACE_KIND };
}

/**
 * Verified (2026-12-17): `PUT /rest/workspaces/<id>` accepts a partial `{ name }` body,
 * so no cached metadata is needed or sent.
 */
export function buildRenameProjectPayload(newName) {
  return { name: requireName(newName) };
}

/** Single chat id (not an array). */
export function buildAddChatPayload(chatId) {
  return { conversationId: requireId(chatId, "chatId") };
}

// ---------------------------------------------------------------------------
// Pagination
// ---------------------------------------------------------------------------

/**
 * Top-level `nextPageToken` from `GET /rest/app-chat/conversations` or `GET /rest/workspaces`.
 * Omitted on the last page.
 * @returns {string | null}
 */
export function extractNextPageToken(response) {
  const token = response?.nextPageToken;
  return typeof token === "string" && token ? token : null;
}

// ---------------------------------------------------------------------------
// Normalizers
// ---------------------------------------------------------------------------

export function normalizeChat(raw) {
  if (!raw || typeof raw.conversationId !== "string" || !raw.conversationId) {
    return null;
  }
  const projectId = typeof raw.workspaceId === "string" && raw.workspaceId ? raw.workspaceId : null;
  return {
    id: raw.conversationId,
    title: String(raw.title ?? "").trim() || "Untitled chat",
    url: `https://grok.com/c/${raw.conversationId}`,
    projectId,
    nativeFolderId: projectId,
    updatedAt: raw.modifyTime ?? raw.createTime ?? undefined,
  };
}

export function normalizeProject(raw) {
  if (!raw || typeof raw.workspaceId !== "string" || !raw.workspaceId) {
    return null;
  }
  return {
    id: raw.workspaceId,
    name: String(raw.name ?? "").trim() || "Untitled project",
  };
}

/** `POST /rest/workspaces` response: created object at top level (`workspaceId`). */
export function extractCreatedProject(response) {
  const project = normalizeProject(response);
  if (!project) {
    throw new Error("Grok create-project response did not contain workspaceId");
  }
  return project;
}

/** Chat ids currently filed in a Project (used for pre-delete evacuation). */
export function selectChatIdsInProject(chats, projectId) {
  return (Array.isArray(chats) ? chats : [])
    .filter((chat) => chat && chat.projectId === projectId)
    .map((chat) => chat.id);
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export function classifyGrokError(status, body) {
  const detail = typeof body === "string" ? body : body?.message || body?.error || "";
  if (status === 401 || status === 403) {
    return { code: "auth", retryable: false, message: `Grok session not authorized (HTTP ${status}). Sign in to grok.com and retry.` };
  }
  if (status === 404) {
    return { code: "not_found", retryable: false, message: `Grok resource not found (HTTP 404)${detail ? `: ${detail}` : ""}` };
  }
  if (status === 429) {
    return { code: "rate_limited", retryable: true, message: "Grok rate limit reached (HTTP 429). Wait and retry." };
  }
  if (status >= 500) {
    return { code: "server", retryable: true, message: `Grok server error (HTTP ${status})` };
  }
  return { code: "unknown", retryable: false, message: `Grok request failed (HTTP ${status})${detail ? `: ${detail}` : ""}` };
}
