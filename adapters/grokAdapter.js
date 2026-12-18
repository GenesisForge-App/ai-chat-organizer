import { BaseAdapter } from "./baseAdapter.js";
import {
  buildAddChatPayload,
  buildAddChatUrl,
  buildCreateProjectPayload,
  buildCreateProjectUrl,
  buildDeleteProjectUrl,
  buildGrokHeaders,
  buildListChatsUrl,
  buildListProjectsUrl,
  buildRemoveChatUrl,
  buildRenameProjectPayload,
  buildRenameProjectUrl,
  classifyGrokError,
  extractCreatedProject,
  extractNextPageToken,
  normalizeChat,
  normalizeProject,
  selectChatIdsInProject,
} from "./grokProtocol.js";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class GrokAdapter extends BaseAdapter {
  /**
   * @param {object} [options]
   * @param {number} [options.maxPages]
   * @param {number} [options.requestDelayMs]
   */
  constructor({ maxPages = 50, requestDelayMs = 500 } = {}) {
    super({
      id: "grok",
      name: "Grok",
      capabilities: {
        moveIsOneWay: false,
        deleteDeletesChats: false,
        supportsCreateProject: true,
        supportsRenameProject: true,
        supportsDeleteProject: true,
        folderTerm: "Project",
      },
    });
    this.maxPages = maxPages;
    this.requestDelayMs = requestDelayMs;
    /** @type {Map<string, string | null>} chatId -> projectId from the latest list */
    this._chatProjects = new Map();
  }

  async _fetchJson(url, { method = "GET", body = undefined } = {}) {
    const response = await fetch(url, {
      method,
      credentials: "include",
      headers: buildGrokHeaders(),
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
      const info = classifyGrokError(response.status, parsed ?? text);
      const err = new Error(info.message);
      err.code = info.code;
      err.status = response.status;
      err.retryable = info.retryable;
      throw err;
    }

    return parsed;
  }

  /** Fetch all Projects via `nextPageToken` pagination (cursor-guarded). */
  async fetchNativeFolders() {
    const projectsById = new Map();
    const seenTokens = new Set();
    let pageToken = null;

    for (let page = 0; page < this.maxPages; page++) {
      const data = await this._fetchJson(buildListProjectsUrl({ pageToken }), { method: "GET" });
      const rows = Array.isArray(data?.workspaces) ? data.workspaces : [];
      for (const row of rows) {
        const project = normalizeProject(row);
        if (project) projectsById.set(project.id, project);
      }

      const next = extractNextPageToken(data);
      if (!next || seenTokens.has(next) || rows.length === 0) break;
      seenTokens.add(next);
      pageToken = next;
    }

    return Array.from(projectsById.values());
  }

  /** Fetch all chats (standalone and filed, `workspaceId` on filed ones) via `nextPageToken`. */
  async fetchAllChats() {
    const chatsById = new Map();
    const seenTokens = new Set();
    let pageToken = null;

    for (let page = 0; page < this.maxPages; page++) {
      const data = await this._fetchJson(buildListChatsUrl({ pageToken }), { method: "GET" });
      const rows = Array.isArray(data?.conversations) ? data.conversations : [];
      for (const row of rows) {
        const chat = normalizeChat(row);
        if (chat) chatsById.set(chat.id, chat);
      }

      const next = extractNextPageToken(data);
      if (!next || seenTokens.has(next) || rows.length === 0) break;
      seenTokens.add(next);
      pageToken = next;
    }

    const chats = Array.from(chatsById.values());
    this._chatProjects = new Map(chats.map((chat) => [chat.id, chat.projectId]));
    return chats;
  }

  /** `POST /rest/workspaces` with `{ name, kind }` (no instructions, no files). */
  async createNativeFolder(fullPath) {
    const response = await this._fetchJson(buildCreateProjectUrl(), {
      method: "POST",
      body: buildCreateProjectPayload(fullPath),
    });
    return extractCreatedProject(response);
  }

  /** Partial `PUT /rest/workspaces/<PROJECT_ID>` with `{ name }`. */
  async renameNativeFolder(folderId, newFullPath) {
    const response = await this._fetchJson(buildRenameProjectUrl(folderId), {
      method: "PUT",
      body: buildRenameProjectPayload(newFullPath),
    });
    return normalizeProject(response) ?? { id: folderId, name: String(newFullPath).trim() };
  }

  /**
   * Add or directly reassign a chat (`POST .../<TARGET>/conversations`), or unfile it
   * (`DELETE .../<CURRENT>/conversations/<CHAT_ID>`) when `folderId` is null.
   */
  async moveChatToNativeFolder(chatId, folderId) {
    if (folderId) {
      await this._fetchJson(buildAddChatUrl(folderId), {
        method: "POST",
        body: buildAddChatPayload(chatId),
      });
      this._chatProjects.set(chatId, folderId);
      return { id: chatId, projectId: folderId };
    }

    let currentProjectId = this._chatProjects.get(chatId);
    if (currentProjectId === undefined) {
      await this.fetchAllChats();
      currentProjectId = this._chatProjects.get(chatId);
    }
    if (!currentProjectId) {
      return { id: chatId, projectId: null };
    }

    await this._fetchJson(buildRemoveChatUrl(currentProjectId, chatId), { method: "DELETE" });
    this._chatProjects.set(chatId, null);
    return { id: chatId, projectId: null };
  }

  /**
   * Delete a Project. Grok leaves a dangling `workspaceId` on surviving chats (their page then
   * 404s), so every chat filed in the Project is unassigned first. Any failure aborts the delete.
   */
  async deleteNativeFolder(folderId) {
    const chats = await this.fetchAllChats();
    const chatIds = selectChatIdsInProject(chats, folderId);

    for (let i = 0; i < chatIds.length; i++) {
      try {
        await this._fetchJson(buildRemoveChatUrl(folderId, chatIds[i]), { method: "DELETE" });
      } catch (err) {
        const wrapped = new Error(
          `Could not remove chat ${i + 1} of ${chatIds.length} from the Project; Project NOT deleted: ${err.message}`
        );
        wrapped.code = err.code;
        wrapped.status = err.status;
        wrapped.cause = err;
        throw wrapped;
      }
      this._chatProjects.set(chatIds[i], null);
      if (this.requestDelayMs > 0 && i < chatIds.length - 1) {
        await sleep(this.requestDelayMs);
      }
    }

    if (chatIds.length > 0 && this.requestDelayMs > 0) {
      await sleep(this.requestDelayMs);
    }
    await this._fetchJson(buildDeleteProjectUrl(folderId), { method: "DELETE" });
  }

  /**
   * Observe the sidebar using stable selectors from `docs/grok-capture.md` (Section 8):
   * `[aria-label="App navigation"]` (no hrefs or data-testid exist there).
   * @param {() => void} onChange
   * @returns {() => void}
   */
  observeChanges(onChange) {
    const target =
      document.querySelector('[aria-label="App navigation"]') ?? document.querySelector("aside");
    if (!target) {
      return () => {};
    }

    let debounceTimer = null;
    const observer = new MutationObserver(() => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => onChange(), 300);
    });
    observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-label", "aria-expanded"],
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

  async deleteProject(projectId) {
    return this.deleteNativeFolder(projectId);
  }
}
