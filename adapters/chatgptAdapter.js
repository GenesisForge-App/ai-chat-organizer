import { BaseAdapter } from "./baseAdapter.js";
import {
  buildChatGPTHeaders,
  buildCreateProjectPayload,
  buildCreateProjectUrl,
  buildDeleteProjectUrl,
  buildListChatsUrl,
  buildListProjectsUrl,
  buildMoveChatPayload,
  buildMoveChatUrl,
  buildRenameProjectPayload,
  buildRenameProjectUrl,
  buildSessionUrl,
  classifyChatGPTError,
  extractCreatedProject,
  extractCursor,
  extractProjectMeta,
  extractSessionAuth,
  nextChatOffset,
  normalizeChat,
  normalizeProject,
} from "./chatgptProtocol.js";

const CHAT_PAGE_SIZE = 20;
const NAV_SELECTOR = 'nav[aria-label="Chat history"]';

export class ChatGPTAdapter extends BaseAdapter {
  /**
   * @param {object} [options]
   * @param {number} [options.maxPages]
   * @param {number} [options.requestDelayMs]
   */
  constructor({ maxPages = 100, requestDelayMs = 500 } = {}) {
    super({
      id: "chatgpt",
      name: "ChatGPT",
      capabilities: {
        moveIsOneWay: false,
        deleteDeletesChats: true,
        supportsCreateProject: true,
        supportsRenameProject: true,
        supportsDeleteProject: true,
        folderTerm: "Project",
        retainedAssetsWarning:
          "the Project's custom instructions and settings will still be deleted, while files saved to your Library will not be",
      },
    });
    this.maxPages = maxPages;
    this.requestDelayMs = requestDelayMs;
    /** @type {{ accessToken: string, accountId: string | null } | null} */
    this._auth = null;
    /** @type {Map<string, { instructions: string, emoji: string | null, theme: string | null }>} */
    this._projectMeta = new Map();
  }

  /** Fetch and cache `{ accessToken, accountId }` from same-origin `GET /api/auth/session`. */
  async _loadAuth({ force = false } = {}) {
    if (this._auth && !force) return this._auth;

    const response = await fetch(buildSessionUrl(), { credentials: "include" });
    if (!response.ok) {
      throw new Error(`Could not read ChatGPT session (HTTP ${response.status}). Sign in to chatgpt.com and retry.`);
    }
    const auth = extractSessionAuth(await response.json().catch(() => null));
    if (!auth) {
      throw new Error("ChatGPT session has no accessToken. Sign in to chatgpt.com and retry.");
    }
    this._auth = auth;
    return auth;
  }

  async _fetchJson(url, { method = "GET", body = undefined } = {}) {
    const attempt = async (auth) => {
      const response = await fetch(url, {
        method,
        credentials: "include",
        headers: buildChatGPTHeaders(auth),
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
      return { response, parsed, text };
    };

    let result = await attempt(await this._loadAuth());
    if (result.response.status === 401) {
      // Token expired: refresh the session once and retry.
      result = await attempt(await this._loadAuth({ force: true }));
    }

    if (!result.response.ok) {
      const info = classifyChatGPTError(result.response.status, result.parsed ?? result.text);
      const err = new Error(info.message);
      err.code = info.code;
      err.status = result.response.status;
      err.retryable = info.retryable;
      throw err;
    }
    return result.parsed;
  }

  /** Fetch all Projects via cursor-paginated `gizmos/snorlax/sidebar` (Custom GPTs filtered out). */
  async fetchNativeFolders() {
    const projectsById = new Map();
    const meta = new Map();
    const seenCursors = new Set();
    let cursor = null;

    for (let page = 0; page < this.maxPages; page++) {
      const data = await this._fetchJson(buildListProjectsUrl({ cursor }), { method: "GET" });
      const items = Array.isArray(data?.items) ? data.items : [];
      for (const item of items) {
        const project = normalizeProject(item);
        if (!project) continue;
        projectsById.set(project.id, project);
        const m = extractProjectMeta(item);
        if (m) meta.set(project.id, m);
      }

      const next = extractCursor(data);
      if (!next || seenCursors.has(next) || items.length === 0) break;
      seenCursors.add(next);
      cursor = next;
    }

    this._projectMeta = meta;
    return Array.from(projectsById.values());
  }

  /** Fetch all chats (standalone and filed) via offset pagination, guarded against repeats. */
  async fetchAllChats() {
    const chatsById = new Map();
    const seenOffsets = new Set();
    let offset = 0;

    for (let page = 0; page < this.maxPages; page++) {
      if (seenOffsets.has(offset)) break;
      seenOffsets.add(offset);

      const data = await this._fetchJson(buildListChatsUrl({ offset, limit: CHAT_PAGE_SIZE }), { method: "GET" });
      const items = Array.isArray(data?.items) ? data.items : [];
      for (const item of items) {
        const chat = normalizeChat(item);
        if (chat) chatsById.set(chat.id, chat);
      }

      const next = nextChatOffset(data, offset, CHAT_PAGE_SIZE);
      if (next === null) break;
      offset = next;
    }

    return Array.from(chatsById.values());
  }

  /** `POST /backend-api/projects` with a blank body (empty instructions). */
  async createNativeFolder(fullPath) {
    const response = await this._fetchJson(buildCreateProjectUrl(), {
      method: "POST",
      body: buildCreateProjectPayload(fullPath),
    });
    const project = extractCreatedProject(response);
    this._projectMeta.set(project.id, { instructions: "", emoji: null, theme: null });
    return project;
  }

  /**
   * Rename via full-object `PATCH /backend-api/projects/<PROJECT_ID>`. The current
   * instructions/emoji/theme are resent from cache so renaming never erases them.
   */
  async renameNativeFolder(folderId, newFullPath) {
    let meta = this._projectMeta.get(folderId);
    if (!meta) {
      await this.fetchNativeFolders();
      meta = this._projectMeta.get(folderId);
    }

    const body = buildRenameProjectPayload(newFullPath, meta); // throws if metadata unavailable
    const response = await this._fetchJson(buildRenameProjectUrl(folderId), { method: "PATCH", body });
    const project = normalizeProject({ gizmo: { gizmo: response?.resource?.gizmo } });
    this._projectMeta.set(folderId, { instructions: body.instructions, emoji: body.emoji, theme: body.theme });
    return project ?? { id: folderId, name: body.name };
  }

  /** Move, directly reassign, or unfile (`null`) a chat via `PATCH /backend-api/conversation/<CHAT_ID>`. */
  async moveChatToNativeFolder(chatId, folderId) {
    await this._fetchJson(buildMoveChatUrl(chatId), {
      method: "PATCH",
      body: buildMoveChatPayload(folderId ?? null),
    });
    return { id: chatId, projectId: folderId ?? null };
  }

  /**
   * Permanently delete a Project and every chat in it. `core/actions.js` offers the
   * evacuate-first flow (chats moved to Uncategorized) before this is called.
   */
  async deleteNativeFolder(folderId) {
    await this._fetchJson(buildDeleteProjectUrl(folderId), { method: "DELETE" });
    this._projectMeta.delete(folderId);
  }

  /**
   * Observe ONLY `nav[aria-label="Chat history"]` (no `document.body` fallback, so the
   * extension's own Shadow DOM can never feed back into the observer). If React replaces the
   * nav element during an SPA transition, the observer is re-attached to the new element.
   * @param {() => void} onChange
   * @returns {() => void}
   */
  observeChanges(onChange) {
    let debounceTimer = null;
    let observer = null;
    let observed = null;
    let attachedOnce = false;

    const notify = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => onChange(), 300);
    };

    const attach = () => {
      const nav = document.querySelector(NAV_SELECTOR);
      if (nav === observed) return;
      observer?.disconnect();
      observer = null;
      observed = nav;
      if (!nav) return;
      observer = new MutationObserver(notify);
      observer.observe(nav, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["href", "aria-label"],
      });
      // A replaced nav means the sidebar was re-rendered: refresh. The first attach is covered by bootstrap.
      if (attachedOnce) notify();
      attachedOnce = true;
    };

    attach();
    const watchTimer = setInterval(attach, 1000);

    return () => {
      clearInterval(watchTimer);
      clearTimeout(debounceTimer);
      observer?.disconnect();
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
