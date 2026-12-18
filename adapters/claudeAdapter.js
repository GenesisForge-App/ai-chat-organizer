import { BaseAdapter } from "./baseAdapter.js";
import {
  buildCreateProjectPayload,
  buildCreateProjectUrl,
  buildDeleteProjectUrl,
  buildListChatsUrl,
  buildListProjectsUrl,
  buildMoveManyPayload,
  buildMoveManyUrl,
  buildRenameProjectPayload,
  buildRenameProjectUrl,
  classifyClaudeError,
  extractCreatedProject,
  normalizeChat,
  normalizeProject,
  readCookieValue,
  selectChatOrgId,
  validateMoveManyResponse,
} from "./claudeProtocol.js";

const MOVE_BATCH_SIZE = 50;

export class ClaudeAdapter extends BaseAdapter {
  /**
   * @param {object} [options]
   * @param {number} [options.maxPages]
   * @param {number} [options.requestDelayMs]
   */
  constructor({ maxPages = 50, requestDelayMs = 500 } = {}) {
    super({
      id: "claude",
      name: "Claude",
      capabilities: {
        moveIsOneWay: false,
        deleteDeletesChats: true,
        supportsCreateProject: true,
        supportsRenameProject: true,
        supportsDeleteProject: true,
        folderTerm: "Project",
        retainedAssetsWarning: "Project files and custom instructions will still be deleted",
      },
    });
    this.maxPages = maxPages;
    this.requestDelayMs = requestDelayMs;
    this._orgId = null;
  }

  /**
   * Resolve and cache `<ORG_ID>` from `document.cookie` (`lastActiveOrg`),
   * falling back to `GET /api/organizations` (`capabilities.includes("chat")`).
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

    const orgs = await this._fetchJson("/api/organizations", { method: "GET" });
    const orgId = selectChatOrgId(orgs);
    if (!orgId) {
      throw new Error(
        "Could not resolve Claude organization UUID (lastActiveOrg cookie missing and /api/organizations returned no chat-capable org)"
      );
    }
    this._orgId = orgId;
    return this._orgId;
  }

  async _fetchJson(url, { method = "GET", body = undefined } = {}) {
    const headers = {};
    if (body !== undefined) {
      headers["content-type"] = "application/json";
    }

    const response = await fetch(url, {
      method,
      credentials: "include",
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await response.text();
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }

    if (!response.ok) {
      const info = classifyClaudeError(response.status, parsed ?? text);
      const err = new Error(info.message);
      err.code = info.code;
      err.status = response.status;
      err.retryable = info.retryable;
      throw err;
    }

    return parsed;
  }

  /**
   * Fetch all active regular Claude Chat Projects via offset-paginated `projects_v2`.
   */
  async fetchNativeFolders({ includeArchived = false } = {}) {
    const orgId = await this._resolveOrgId();
    const projectsById = new Map();
    const seenOffsets = new Set();
    const pageSize = 30;
    let offset = 0;

    for (let page = 0; page < this.maxPages; page++) {
      if (seenOffsets.has(offset)) break;
      seenOffsets.add(offset);

      const url = buildListProjectsUrl(orgId, {
        limit: pageSize,
        offset,
        isArchived: includeArchived,
      });
      const data = await this._fetchJson(url, { method: "GET" });
      const rows = Array.isArray(data?.data) ? data.data : [];

      for (const row of rows) {
        const project = normalizeProject(row);
        if (project) {
          projectsById.set(project.id, project);
        }
      }

      if (!data?.pagination?.has_more || rows.length === 0) {
        break;
      }
      offset += pageSize;
    }

    return Array.from(projectsById.values());
  }

  /**
   * Fetch all standalone and filed chats directly from `chat_conversations_v2`
   * (no per-project timeline fan-out required).
   */
  async fetchAllChats() {
    const orgId = await this._resolveOrgId();
    const chatsById = new Map();
    const seenOffsets = new Set();
    const pageSize = 30;
    let offset = 0;

    for (let page = 0; page < this.maxPages; page++) {
      if (seenOffsets.has(offset)) break;
      seenOffsets.add(offset);

      const url = buildListChatsUrl(orgId, {
        limit: pageSize,
        offset,
        archived: false,
      });
      const data = await this._fetchJson(url, { method: "GET" });
      const rows = Array.isArray(data?.data) ? data.data : [];

      for (const row of rows) {
        const chat = normalizeChat(row);
        if (chat) {
          chatsById.set(chat.id, chat);
        }
      }

      if (!data?.has_more || rows.length === 0) {
        break;
      }
      offset += pageSize;
    }

    return Array.from(chatsById.values());
  }

  /**
   * Create a blank organizational Chat Project (`POST /api/organizations/<ORG_ID>/projects`).
   */
  async createNativeFolder(fullPath) {
    const orgId = await this._resolveOrgId();
    const response = await this._fetchJson(buildCreateProjectUrl(orgId), {
      method: "POST",
      body: buildCreateProjectPayload(fullPath),
    });
    return extractCreatedProject(response);
  }

  /**
   * Rename a Chat Project via partial `PUT /api/organizations/<ORG_ID>/projects/<PROJECT_ID>`.
   */
  async renameNativeFolder(folderId, newFullPath) {
    const orgId = await this._resolveOrgId();
    const response = await this._fetchJson(buildRenameProjectUrl(orgId, folderId), {
      method: "PUT",
      body: buildRenameProjectPayload(newFullPath),
    });
    return normalizeProject(response) ?? { id: folderId, name: String(newFullPath).trim() };
  }

  /**
   * Move, reassign, or unfile a single chat via `POST .../chat_conversations/move_many`.
   */
  async moveChatToNativeFolder(chatId, folderId) {
    await this.moveChatsToNativeFolder([chatId], folderId);
    return { id: chatId, projectId: folderId ?? null };
  }

  /**
   * Batch move, reassign, or unfile chats via `POST .../chat_conversations/move_many`,
   * chunked safely at 50 UUIDs per request.
   */
  async moveChatsToNativeFolder(chatIds, folderId = null) {
    const uniqueIds = Array.from(new Set(chatIds));
    if (uniqueIds.length === 0) {
      return { moved: [] };
    }

    const orgId = await this._resolveOrgId();
    const url = buildMoveManyUrl(orgId);
    const allMoved = [];

    for (let i = 0; i < uniqueIds.length; i += MOVE_BATCH_SIZE) {
      const chunk = uniqueIds.slice(i, i + MOVE_BATCH_SIZE);
      const response = await this._fetchJson(url, {
        method: "POST",
        body: buildMoveManyPayload(chunk, folderId),
      });
      const validated = validateMoveManyResponse(response, chunk);
      allMoved.push(...validated.moved);
    }

    return { moved: allMoved };
  }

  /**
   * Permanently delete a Chat Project and its contained sessions (`DELETE .../projects/<PROJECT_ID>`).
   */
  async deleteNativeFolder(folderId) {
    const orgId = await this._resolveOrgId();
    await this._fetchJson(buildDeleteProjectUrl(orgId, folderId), {
      method: "DELETE",
    });
  }

  /**
   * Observe sidebar changes using stable non-hashed selectors from `docs/claude-chat-projects-capture.md`.
   * @param {() => void} onChange
   * @returns {() => void}
   */
  observeChanges(onChange) {
    const targets = [
      document.querySelector('[data-testid="sidebar-recents"]'),
      document.querySelector('[data-testid="sidebar-projects"]'),
    ].filter(Boolean);

    if (targets.length === 0) {
      const fallback =
        document.querySelector('nav[aria-label="Navigation"]') ??
        document.querySelector('complementary[aria-label="Sidebar"]') ??
        document.querySelector('[data-testid="sidebar"]');
      if (fallback) targets.push(fallback);
    }

    if (targets.length === 0) {
      return () => {};
    }

    let debounceTimer = null;
    const notify = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => onChange(), 300);
    };

    const observers = targets.map((target) => {
      const obs = new MutationObserver(notify);
      obs.observe(target, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href", "aria-label"],
        characterData: true,
      });
      return obs;
    });

    return () => {
      clearTimeout(debounceTimer);
      for (const obs of observers) {
        obs.disconnect();
      }
    };
  }

  // BaseAdapter contract bindings
  async listProjects() {
    return this.fetchNativeFolders({ includeArchived: false });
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
