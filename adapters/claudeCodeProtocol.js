/**
 * Pure JavaScript protocol & immutable `ccd/dframe-store` state transformers
 * for Claude Code (`https://claude.ai/code`) native Sections.
 * Zero DOM or network dependencies.
 */

export const CLAUDE_CODE_HEADERS = Object.freeze({
  "anthropic-version": "2023-06-01",
  "anthropic-beta": "ccr-byoc-2025-07-29",
  "anthropic-client-feature": "ccr",
  "anthropic-client-platform": "web_claude_ai",
  "anthropic-client-version": "1.0.0",
  "content-type": "application/json",
});

export const DFRAME_STORE_KEY = "ccd/dframe-store";

function requireNonEmpty(value, label) {
  const clean = String(value ?? "").trim();
  if (!clean) throw new Error(`${label} cannot be empty`);
  return clean;
}

// ---------------------------------------------------------------------------
// Headers & URL Builders
// ---------------------------------------------------------------------------

/**
 * Headers for `/v1/code/*` requests (includes `x-organization-uuid`).
 * @param {string} orgId
 */
export function buildClaudeCodeHeaders(orgId) {
  return {
    ...CLAUDE_CODE_HEADERS,
    "x-organization-uuid": requireNonEmpty(orgId, "orgId"),
  };
}

/**
 * Headers for `PUT /api/claude_code/organizations/<ORG_ID>/user_settings`.
 * Note: `if-match` expects the unquoted `sha256:<HEX>` checksum string.
 * @param {string} prevChecksum
 */
export function buildUserSettingsPutHeaders(prevChecksum) {
  const raw = requireNonEmpty(prevChecksum, "prevChecksum").replace(/^"|"$/g, "");
  const normalized = raw.startsWith("sha256:") ? raw : `sha256:${raw}`;
  return {
    "if-match": normalized,
    "content-type": "application/json",
    "anthropic-client-platform": CLAUDE_CODE_HEADERS["anthropic-client-platform"],
    "anthropic-client-version": CLAUDE_CODE_HEADERS["anthropic-client-version"],
  };
}

export function buildListCodeSessionsUrl({ cursor = null, limit = 50 } = {}) {
  const params = new URLSearchParams();
  params.append("statuses", "active");
  params.append("statuses", "paused");
  params.set("limit", String(limit));
  params.set("include_pinned_beyond_page", "true");
  params.set("omit_bound_device", "true");
  if (cursor) {
    params.set("cursor", String(cursor));
  }
  return `/v1/code/sessions?${params.toString()}`;
}

export function buildUserSettingsUrl(orgId) {
  const org = encodeURIComponent(requireNonEmpty(orgId, "orgId"));
  return `/api/claude_code/organizations/${org}/user_settings`;
}

// ---------------------------------------------------------------------------
// ID & URL Normalization (`cse_<SUFFIX>` <-> `code:session_<SUFFIX>` <-> URL)
// ---------------------------------------------------------------------------

export function extractSessionSuffix(idOrKey) {
  const raw = requireNonEmpty(idOrKey, "sessionId");
  if (raw.startsWith("code:session_")) return raw.slice("code:session_".length);
  if (raw.startsWith("session_")) return raw.slice("session_".length);
  if (raw.startsWith("cse_")) return raw.slice("cse_".length);
  return raw;
}

export function sessionIdToAssignmentKey(sessionId) {
  return `code:session_${extractSessionSuffix(sessionId)}`;
}

export function assignmentKeyToSessionId(assignmentKey) {
  return `cse_${extractSessionSuffix(assignmentKey)}`;
}

export function sessionIdToUrl(sessionId) {
  return `https://claude.ai/code/session_${extractSessionSuffix(sessionId)}`;
}

export function ensureGroupIdPrefix(groupId) {
  const raw = requireNonEmpty(groupId, "groupId");
  return raw.startsWith("cg-") ? raw : `cg-${raw}`;
}

// ---------------------------------------------------------------------------
// Normalizers
// ---------------------------------------------------------------------------

export function parseDframeStore(userSettingsJson) {
  const rawEntry = userSettingsJson?.content?.entries?.[DFRAME_STORE_KEY];
  let parsed = null;
  if (typeof rawEntry === "string" && rawEntry.trim()) {
    try {
      parsed = JSON.parse(rawEntry);
    } catch {
      parsed = null;
    }
  } else if (rawEntry && typeof rawEntry === "object") {
    parsed = structuredClone(rawEntry);
  }

  const base = parsed && typeof parsed === "object" ? parsed : {};
  const state = base.state && typeof base.state === "object" ? base.state : {};

  return {
    ...base,
    version: typeof base.version === "number" ? base.version : 1,
    updatedAt: typeof base.updatedAt === "number" ? base.updatedAt : Date.now(),
    state: {
      ...state,
      sidebarSections: Array.isArray(state.sidebarSections) ? state.sidebarSections : [],
      customGroups: Array.isArray(state.customGroups) ? state.customGroups : [],
      customGroupAssignments:
        state.customGroupAssignments && typeof state.customGroupAssignments === "object"
          ? state.customGroupAssignments
          : {},
      customGroupOrder:
        state.customGroupOrder && typeof state.customGroupOrder === "object"
          ? state.customGroupOrder
          : {},
    },
  };
}

/**
 * Extract only `mode === "code"` native Sections from a parsed `ccd/dframe-store`.
 */
export function extractCodeSections(store) {
  const groups = Array.isArray(store?.state?.customGroups) ? store.state.customGroups : [];
  return groups
    .filter((g) => g && g.mode === "code" && typeof g.id === "string")
    .map((g) => ({
      id: g.id,
      name: String(g.name ?? "").trim(),
      mode: "code",
    }));
}

/**
 * Normalize a `GET /v1/code/sessions` record joined against `state.customGroupAssignments`.
 */
export function normalizeCodeSession(raw, assignments = {}) {
  if (!raw || typeof raw.id !== "string") {
    return null;
  }
  const key = sessionIdToAssignmentKey(raw.id);
  const assignedGroupId = typeof assignments?.[key] === "string" && assignments[key] ? assignments[key] : null;
  const tags = Array.isArray(raw.tags) ? raw.tags : [];

  return {
    id: raw.id,
    title: String(raw.title ?? "").trim() || "Untitled session",
    url: sessionIdToUrl(raw.id),
    projectId: assignedGroupId,
    nativeFolderId: assignedGroupId,
    status: String(raw.status ?? "active"),
    isPinned: tags.includes("ui:pinned"),
    updatedAt: raw.last_event_at ?? raw.updated_at ?? raw.created_at ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Immutable `ccd/dframe-store` State Transformers
// ---------------------------------------------------------------------------

function reindexSidebarSections(sections) {
  return sections.map((sec, idx) => ({
    ...sec,
    order: idx,
  }));
}

function createManualSidebarSection(groupId, name, order) {
  return {
    id: groupId,
    kind: "manual",
    v: 2,
    name,
    order,
    members: [],
    sortBy: "recency",
    ascending: false,
    show: {
      metadata: false,
      emptyGroups: false,
      sideChats: false,
      slack: true,
      terminal: true,
      allRows: false,
    },
    collapsed: false,
    shown: true,
  };
}

/**
 * Create a new `mode: "code"` Section in `customGroups[]` and `sidebarSections[]`.
 * Preserves all existing `mode !== "code"` groups, built-in sections, and `customGroupOrder`.
 */
export function createCodeSection(store, name, newGroupId, { now = Date.now() } = {}) {
  const cleanName = requireNonEmpty(name, "Section name");
  const groupId = ensureGroupIdPrefix(newGroupId);
  const next = parseDframeStore({ content: { entries: { [DFRAME_STORE_KEY]: structuredClone(store) } } });
  next.updatedAt = now;

  if (!next.state.customGroups.some((g) => g.id === groupId)) {
    next.state.customGroups.push({
      id: groupId,
      name: cleanName,
      mode: "code",
    });
  }

  if (!next.state.sidebarSections.some((s) => s.id === groupId)) {
    const sessionsIdx = next.state.sidebarSections.findIndex((s) => s.id === "sessions");
    const insertIdx = sessionsIdx !== -1 ? sessionsIdx : next.state.sidebarSections.length;
    const entry = createManualSidebarSection(groupId, cleanName, insertIdx);
    next.state.sidebarSections.splice(insertIdx, 0, entry);
    next.state.sidebarSections = reindexSidebarSections(next.state.sidebarSections);
  }

  return next;
}

/**
 * Rename an existing `mode: "code"` Section without touching other fields or cowork groups.
 */
export function renameCodeSection(store, groupId, newName, { now = Date.now() } = {}) {
  return renameCodeSectionsBatch(store, [{ groupId, newName }], { now });
}

/**
 * Atomically rename one or more `mode: "code"` Sections in a single `ccd/dframe-store` update.
 * @param {object} store
 * @param {Array<{ groupId: string, newName: string }>} renames
 */
export function renameCodeSectionsBatch(store, renames, { now = Date.now() } = {}) {
  const next = parseDframeStore({ content: { entries: { [DFRAME_STORE_KEY]: structuredClone(store) } } });
  next.updatedAt = now;

  const renameMap = new Map();
  for (const item of renames) {
    const id = requireNonEmpty(item.groupId, "groupId");
    const cleanName = requireNonEmpty(item.newName, "newName");
    renameMap.set(id, cleanName);
  }

  let matchedCount = 0;
  for (const group of next.state.customGroups) {
    if (group.mode === "code" && renameMap.has(group.id)) {
      group.name = renameMap.get(group.id);
      matchedCount += 1;
    }
  }

  if (matchedCount === 0 && renameMap.size > 0) {
    throw new Error(`No matching mode="code" section found for rename`);
  }

  for (const section of next.state.sidebarSections) {
    if (renameMap.has(section.id)) {
      section.name = renameMap.get(section.id);
    }
  }

  return next;
}

/**
 * Assign, reassign, or unassign one or more Code sessions atomically.
 * - Updates BOTH `customGroupAssignments` and `sidebarSections[].members[]`.
 * - When `targetGroupId` is null, DELETES the key from `customGroupAssignments` (never sets `null`).
 * - Leaves `customGroupOrder` untouched.
 */
export function assignSessionsToSection(store, sessionIds, targetGroupId = null, { now = Date.now() } = {}) {
  const ids = Array.isArray(sessionIds) ? sessionIds : [sessionIds];
  const keys = Array.from(new Set(ids.map((id) => sessionIdToAssignmentKey(id))));
  const keySet = new Set(keys);

  const next = parseDframeStore({ content: { entries: { [DFRAME_STORE_KEY]: structuredClone(store) } } });
  next.updatedAt = now;

  // Remove keys from any existing sidebarSections[].members[]
  for (const section of next.state.sidebarSections) {
    if (Array.isArray(section.members)) {
      section.members = section.members.filter((m) => !keySet.has(m));
    }
  }

  if (targetGroupId) {
    const targetId = requireNonEmpty(targetGroupId, "targetGroupId");
    for (const key of keys) {
      next.state.customGroupAssignments[key] = targetId;
    }

    const targetSection = next.state.sidebarSections.find((s) => s.id === targetId);
    if (targetSection) {
      const existing = Array.isArray(targetSection.members) ? targetSection.members : [];
      targetSection.members = Array.from(new Set([...existing, ...keys]));
    }
  } else {
    for (const key of keys) {
      delete next.state.customGroupAssignments[key];
    }
  }

  return next;
}

/**
 * Delete a `mode: "code"` Section from `customGroups[]` and `sidebarSections[]`,
 * re-index `order` cleanly, and delete member keys pointing to `groupId` from `customGroupAssignments`.
 * Preserves all `mode !== "code"` groups and built-in sections.
 */
export function deleteCodeSection(store, groupId, { now = Date.now() } = {}) {
  const id = requireNonEmpty(groupId, "groupId");
  const next = parseDframeStore({ content: { entries: { [DFRAME_STORE_KEY]: structuredClone(store) } } });
  next.updatedAt = now;

  next.state.customGroups = next.state.customGroups.filter(
    (g) => !(g.id === id && g.mode === "code")
  );
  next.state.sidebarSections = reindexSidebarSections(
    next.state.sidebarSections.filter((s) => s.id !== id)
  );

  for (const [key, assignedId] of Object.entries(next.state.customGroupAssignments)) {
    if (assignedId === id) {
      delete next.state.customGroupAssignments[key];
    }
  }

  return next;
}

/**
 * Build the `PUT /api/claude_code/organizations/<ORG_ID>/user_settings` JSON body.
 * Sends ONLY `ccd/dframe-store` so unrelated `content.entries` keys are untouched.
 */
export function buildUserSettingsPutBody(nextStore) {
  return {
    entries: {
      [DFRAME_STORE_KEY]: JSON.stringify(nextStore),
    },
  };
}
