import { BaseAdapter } from "./baseAdapter.js";
import { classifyClaudeError, readCookieValue, selectChatOrgId } from "./claudeProtocol.js";
import {
  assignSessionsToSection,
  buildClaudeCodeHeaders,
  buildListCodeSessionsUrl,
  buildUserSettingsPutBody,
  buildUserSettingsPutHeaders,
  buildUserSettingsUrl,
  createCodeSection,
  deleteCodeSection,
  ensureGroupIdPrefix,
  extractCodeSections,
  normalizeCodeSession,
  parseDframeStore,
  renameCodeSection,
  renameCodeSectionsBatch,
} from "./claudeCodeProtocol.js";

const MAX_CONFLICT_RETRIES = 2;

function safeParseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function generateGroupId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return ensureGroupIdPrefix(crypto.randomUUID());
  }
  const fallback = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return ensureGroupIdPrefix(fallback);
}

export class ClaudeCodeAdapter extends BaseAdapter {
  /**
   * @param {object} [options]
   * @param {number} [options.maxPages]
   * @param {number} [options.requestDelayMs]
   */
  constructor({ maxPages = 50, requestDelayMs = 500 } = {}) {
    super({
      id: "claude-code",
      name: "Claude Code",
      capabilities: {
        moveIsOneWay: false,
        deleteDeletesChats: false,
        supportsCreateProject: true,
        supportsRenameProject: true,
        supportsDeleteProject: true,
        folderTerm: "Section",
      },
    });
    this.maxPages = maxPages;
    this.requestDelayMs = requestDelayMs;
    this._orgId = null;
    this._writeQueue = Promise.resolve();
  }

  /**
   * Resolve and cache `<ORG_ID>` from `lastActiveOrg` cookie with `GET /api/organizations` fallback.
   */
  async _resolveOrgId() {
    if (this._orgId) {
      return this._orgId;
    }

    if (typeof document !== "undefined") {
      const fromCookie = readCookieValue(document.cookie, "lastActiveOrg");
      if (fromCookie) {
        this._orgId = fromCookie;
        return this._orgId;
      }
    }

    const res = await fetch("/api/organizations", {
      method: "GET",
      credentials: "include",
      headers: { accept: "application/json" },
    });
    const text = await res.text();
    const parsed = safeParseJson(text);
    if (!res.ok) {
      const info = classifyClaudeError(res.status, parsed ?? text);
      throw new Error(info.message);
    }
    const orgId = selectChatOrgId(parsed);
    if (!orgId) {
      throw new Error("Could not resolve Claude organization UUID for Claude Code");
    }
    this._orgId = orgId;
    return this._orgId;
  }

  async _fetchUserSettings() {
    const orgId = await this._resolveOrgId();
    const url = buildUserSettingsUrl(orgId);
    const response = await fetch(url, {
      method: "GET",
      credentials: "include",
      cache: "no-store",
      headers: { accept: "application/json" },
    });

    const text = await response.text();
    const parsed = safeParseJson(text);

    if (!response.ok) {
      const info = classifyClaudeError(response.status, parsed ?? text);
      const err = new Error(info.message);
      err.code = info.code;
      err.status = response.status;
      throw err;
    }

    const checksum = parsed?.checksum ?? response.headers.get("etag") ?? "";
    const store = parseDframeStore(parsed);
    return { checksum, store, raw: parsed };
  }

  /**
   * Serialized optimistic-locking write helper for `ccd/dframe-store`.
   * Queues writes sequentially to prevent local checksum races and retries up to
   * 2 times on HTTP 412 / 409 conflict.
   *
   * @param {(store: object) => object} transformFn
   * @returns {Promise<{ store: object, checksum: string }>}
   */
  mutateDframeStore(transformFn) {
    const run = async () => {
      const orgId = await this._resolveOrgId();
      const url = buildUserSettingsUrl(orgId);

      for (let attempt = 0; attempt <= MAX_CONFLICT_RETRIES; attempt++) {
        const { checksum, store } = await this._fetchUserSettings();
        if (!checksum) {
          throw new Error("Claude Code user_settings response did not include a checksum for If-Match locking");
        }

        const nextStore = transformFn(store);
        const response = await fetch(url, {
          method: "PUT",
          credentials: "include",
          headers: buildUserSettingsPutHeaders(checksum),
          body: JSON.stringify(buildUserSettingsPutBody(nextStore)),
        });

        if (response.status === 412 || response.status === 409) {
          if (attempt < MAX_CONFLICT_RETRIES) {
            continue;
          }
          const err = new Error("Claude Code user_settings conflict (HTTP 412/409) persisted after retries. Please refresh and try again.");
          err.code = "SETTINGS_CONFLICT";
          err.status = response.status;
          throw err;
        }

        const text = await response.text();
        const parsed = safeParseJson(text);

        if (!response.ok) {
          const info = classifyClaudeError(response.status, parsed ?? text);
          const err = new Error(info.message);
          err.code = info.code;
          err.status = response.status;
          throw err;
        }

        return {
          store: nextStore,
          checksum: parsed?.checksum ?? checksum,
        };
      }
      throw new Error("Unexpected termination in mutateDframeStore");
    };

    const resultPromise = this._writeQueue.then(run, run);
    this._writeQueue = resultPromise.catch(() => {});
    return resultPromise;
  }

  /**
   * Fetch all `mode === "code"` native Sections from `user_settings`.
   */
  async fetchNativeFolders() {
    const { store } = await this._fetchUserSettings();
    return extractCodeSections(store);
  }

  /**
   * Fetch all active/paused Claude Code sessions via cursor-paginated `/v1/code/sessions`,
   * joined against `ccd/dframe-store` `customGroupAssignments`.
   */
  async fetchAllChats() {
    const orgId = await this._resolveOrgId();
    const { store } = await this._fetchUserSettings();
    const assignments = store.state.customGroupAssignments ?? {};

    const sessionsById = new Map();
    const seenCursors = new Set();
    let cursor = null;

    for (let page = 0; page < this.maxPages; page++) {
      const url = buildListCodeSessionsUrl({ cursor, limit: 50 });
      const response = await fetch(url, {
        method: "GET",
        credentials: "include",
        headers: buildClaudeCodeHeaders(orgId),
      });

      const text = await response.text();
      const data = safeParseJson(text);

      if (!response.ok) {
        const info = classifyClaudeError(response.status, data ?? text);
        const err = new Error(info.message);
        err.code = info.code;
        err.status = response.status;
        throw err;
      }

      const rows = Array.isArray(data?.data) ? data.data : [];
      for (const row of rows) {
        const normalized = normalizeCodeSession(row, assignments);
        if (normalized) {
          sessionsById.set(normalized.id, normalized);
        }
      }

      const nextCursor = typeof data?.next_cursor === "string" && data.next_cursor.length > 0
        ? data.next_cursor
        : null;
      if (!nextCursor || seenCursors.has(nextCursor)) {
        break;
      }
      seenCursors.add(nextCursor);
      cursor = nextCursor;
    }

    return Array.from(sessionsById.values());
  }

  async createNativeFolder(fullPath) {
    const groupId = generateGroupId();
    const cleanName = String(fullPath ?? "").trim();
    await this.mutateDframeStore((store) => createCodeSection(store, cleanName, groupId));
    return { id: groupId, name: cleanName, mode: "code" };
  }

  async renameNativeFolder(folderId, newFullPath) {
    const cleanName = String(newFullPath ?? "").trim();
    await this.mutateDframeStore((store) => renameCodeSection(store, folderId, cleanName));
    return { id: folderId, name: cleanName, mode: "code" };
  }

  /**
   * Atomically rename a branch of Sections in a single `PUT user_settings`.
   * @param {Array<{ projectId: string, newName: string }>} plan
   */
  async renameProjectsBatch(plan) {
    if (!Array.isArray(plan) || plan.length === 0) return;
    const renames = plan.map((item) => ({
      groupId: item.projectId,
      newName: item.newName,
    }));
    await this.mutateDframeStore((store) => renameCodeSectionsBatch(store, renames));
  }

  async moveChatToNativeFolder(chatId, folderId = null) {
    await this.moveChatsToNativeFolder([chatId], folderId);
    return { id: chatId, projectId: folderId ?? null };
  }

  /**
   * Atomically assign, reassign, or unassign multiple Code sessions in a single `PUT user_settings`.
   */
  async moveChatsToNativeFolder(chatIds, folderId = null) {
    const uniqueIds = Array.from(new Set(chatIds));
    if (uniqueIds.length === 0) {
      return { moved: [] };
    }
    await this.mutateDframeStore((store) => assignSessionsToSection(store, uniqueIds, folderId ?? null));
    return { moved: uniqueIds };
  }

  async deleteNativeFolder(folderId) {
    await this.mutateDframeStore((store) => deleteCodeSection(store, folderId));
  }

  /**
   * Observe Claude Code sidebar session changes using only stable non-hashed selectors.
   * @param {() => void} onChange
   * @returns {() => void}
   */
  observeChanges(onChange) {
    const sidebar = document.querySelector('complementary[aria-label="Sidebar"], aside[aria-label="Sidebar"]');
    if (!sidebar) {
      return () => {};
    }

    const isCodeModeActive = () => {
      const path = window.location.pathname;
      if (path === "/code" || path.startsWith("/code/")) {
        return true;
      }
      const checkedRadio = sidebar.querySelector('[role="radiogroup"][aria-label="Mode"] [role="radio"][aria-checked="true"]');
      const label = (checkedRadio?.getAttribute("aria-label") || checkedRadio?.textContent || "").trim();
      return label.startsWith("Code");
    };

    let debounceTimer = null;
    const notify = () => {
      if (!isCodeModeActive()) return;
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (isCodeModeActive()) onChange();
      }, 300);
    };

    const observer = new MutationObserver((mutations) => {
      const hasCodeLinkChange = mutations.some((m) => {
        if (m.type === "attributes" && m.target instanceof Element) {
          return m.target.matches('a[href^="/code/session_"]') || Boolean(m.target.closest('a[href^="/code/session_"]'));
        }
        return true;
      });
      if (hasCodeLinkChange) {
        notify();
      }
    });

    observer.observe(sidebar, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["href", "aria-label"],
      characterData: true,
    });

    return () => {
      clearTimeout(debounceTimer);
      observer.disconnect();
    };
  }

  // BaseAdapter contract bindings
  async listProjects() {
    return this.fetchNativeFolders();
  }

  async listChats() {
    return this.fetchAllChats();
  }

  async createProject(name) {
    return this.createNativeFolder(name);
  }

  async renameProject(projectId, newName) {
    return this.renameNativeFolder(projectId, newName);
  }

  async moveChat(chatId, projectId) {
    return this.moveChatToNativeFolder(chatId, projectId);
  }

  async moveChats(chatIds, projectId) {
    return this.moveChatsToNativeFolder(chatIds, projectId);
  }

  async deleteProject(projectId) {
    return this.deleteNativeFolder(projectId);
  }
}
