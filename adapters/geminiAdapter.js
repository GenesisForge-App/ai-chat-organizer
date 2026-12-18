import { BaseAdapter } from "./baseAdapter.js";
import {
  GEMINI_RPC,
  buildBatchExecuteBody,
  buildCreateNotebookPayload,
  buildDeleteNotebookPayload,
  buildListChatsPayload,
  buildListNotebooksPayload,
  buildMoveChatPayload,
  buildRenameNotebookPayload,
  ensureChatPrefix,
  ensureNotebookPrefix,
  parseBatchExecuteResponse,
  stripChatPrefix,
  stripNotebookPrefix,
} from "./geminiProtocol.js";

const TOKEN_REQUEST_TYPE = "AI_CHAT_ORGANIZER_GEMINI_TOKENS_REQ";
const TOKEN_RESPONSE_TYPE = "AI_CHAT_ORGANIZER_GEMINI_TOKENS_RES";
const BATCHEXECUTE_PATH = "/_/BardChatUi/data/batchexecute";

export class GeminiAdapter extends BaseAdapter {
  /**
   * @param {object} [options]
   * @param {number} [options.maxPages]
   * @param {number} [options.requestDelayMs]
   * @param {string} [options.locale]
   */
  constructor({ maxPages = 50, requestDelayMs = 500, locale = "en" } = {}) {
    super({
      id: "gemini",
      name: "Google Gemini",
      capabilities: {
        moveIsOneWay: false,
        deleteDeletesChats: true,
        supportsCreateProject: true,
        supportsRenameProject: true,
        supportsDeleteProject: true,
        folderTerm: "Notebook",
        retainedAssetsWarning: "NotebookLM sources inside it will still be deleted",
      },
    });
    this.maxPages = maxPages;
    this.requestDelayMs = requestDelayMs;
    this.locale = locale;
    this._reqSeq = Math.floor(100000 + Math.random() * 800000);
    this._notebookMetaCache = new Map();
  }

  async _getTokens(timeoutMs = 3000) {
    return new Promise((resolve, reject) => {
      const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const timer = setTimeout(() => {
        window.removeEventListener("message", onMessage);
        reject(new Error("Timed out waiting for Gemini MAIN-world WIZ_global_data tokens"));
      }, timeoutMs);

      const onMessage = (event) => {
        if (event.source !== window) return;
        const data = event.data;
        if (!data || data.type !== TOKEN_RESPONSE_TYPE || data.requestId !== requestId) return;
        clearTimeout(timer);
        window.removeEventListener("message", onMessage);
        if (!data.tokens?.at || !data.tokens?.bl || !data.tokens?.fSid) {
          reject(new Error("Gemini WIZ_global_data tokens are incomplete (not signed in?)"));
          return;
        }
        resolve(data.tokens);
      };

      window.addEventListener("message", onMessage);
      window.postMessage({ type: TOKEN_REQUEST_TYPE, requestId }, window.location.origin);
    });
  }

  async _rpc(rpcId, payloadArray, { sourcePath = "/app" } = {}) {
    const tokens = await this._getTokens();
    this._reqSeq += 100000;

    const url = new URL(BATCHEXECUTE_PATH, window.location.origin);
    url.searchParams.set("rpcids", rpcId);
    url.searchParams.set("source-path", sourcePath);
    url.searchParams.set("bl", tokens.bl);
    url.searchParams.set("f.sid", tokens.fSid);
    url.searchParams.set("hl", tokens.hl || this.locale);
    url.searchParams.set("_reqid", String(this._reqSeq));
    url.searchParams.set("rt", "c");

    const body = buildBatchExecuteBody(rpcId, payloadArray, tokens.at);
    const response = await fetch(url.toString(), {
      method: "POST",
      credentials: "include",
      headers: {
        "content-type": "application/x-www-form-urlencoded;charset=utf-8",
        "x-same-domain": "1",
      },
      body,
    });

    if (!response.ok) {
      throw new Error(`Gemini RPC ${rpcId} failed with HTTP ${response.status}`);
    }

    const rawText = await response.text();
    return parseBatchExecuteResponse(rawText, rpcId);
  }

  /**
   * Fetch all chats across paginated `MaZiqc` responses with cursor-loop and max-page guards.
   */
  async fetchAllChats() {
    const chatsById = new Map();
    const seenCursors = new Set();
    let cursor = null;

    for (let page = 0; page < this.maxPages; page++) {
      const payload = buildListChatsPayload({ cursor });
      const data = await this._rpc(GEMINI_RPC.LIST_CHATS, payload, { sourcePath: "/app" });
      const entries = Array.isArray(data?.[2]) ? data[2] : [];

      for (const entry of entries) {
        if (!Array.isArray(entry) || !entry[0]) continue;
        const id = ensureChatPrefix(entry[0]);
        const slug = stripChatPrefix(id);
        const title = String(entry[1] ?? "Untitled").trim();
        const projectId = typeof entry[7] === "string" ? ensureNotebookPrefix(entry[7]) : null;
        const tsSec = Array.isArray(entry[5]) ? entry[5][0] : null;

        chatsById.set(id, {
          id,
          title,
          projectId,
          url: `https://gemini.google.com/app/${slug}`,
          updatedAt: typeof tsSec === "number" ? new Date(tsSec * 1000).toISOString() : undefined,
        });
      }

      const nextCursor = typeof data?.[1] === "string" && data[1].length > 0 ? data[1] : null;
      if (!nextCursor || seenCursors.has(nextCursor)) {
        break;
      }
      seenCursors.add(nextCursor);
      cursor = nextCursor;
    }

    return Array.from(chatsById.values());
  }

  /**
   * Fetch all native Notebooks via `CNgdBe` and cache raw metadata per Notebook ID for safe renames.
   */
  async fetchNativeFolders() {
    const data = await this._rpc(
      GEMINI_RPC.LIST_NOTEBOOKS,
      buildListNotebooksPayload({ locale: this.locale }),
      { sourcePath: "/app" }
    );

    const records = Array.isArray(data?.[2]) ? data[2] : [];
    const folders = [];

    for (const nb of records) {
      if (!Array.isArray(nb) || typeof nb[0] !== "string" || !Array.isArray(nb[1])) continue;
      const id = ensureNotebookPrefix(nb[0]);
      const name = String(nb[1][0] ?? "").trim();
      this._notebookMetaCache.set(id, structuredClone(nb[1]));
      folders.push({ id, name });
    }

    return folders;
  }

  /**
   * Create a new blank organizational Notebook via `oMH3Zd`.
   */
  async createNativeFolder(fullPath) {
    const data = await this._rpc(
      GEMINI_RPC.CREATE_NOTEBOOK,
      buildCreateNotebookPayload(fullPath),
      { sourcePath: "/notebooks/create" }
    );
    const id = Array.isArray(data) && typeof data[0] === "string"
      ? ensureNotebookPrefix(data[0])
      : null;

    if (!id) {
      throw new Error("Gemini createNotebook (oMH3Zd) did not return a notebook ID");
    }

    return { id, name: String(fullPath).trim() };
  }

  /**
   * Rename an existing Notebook via `kHv0Vd`.
   * Refuses if cached raw metadata is unavailable so custom instructions/sources are never clobbered.
   */
  async renameNativeFolder(folderId, newFullPath) {
    const id = ensureNotebookPrefix(folderId);
    const cachedMeta = this._notebookMetaCache.get(id);
    if (!cachedMeta) {
      throw new Error(
        `Refusing to rename ${id} without cached Notebook metadata. Refresh folders first to avoid overwriting existing Notebook settings.`
      );
    }

    const payload = buildRenameNotebookPayload(id, newFullPath, cachedMeta);
    await this._rpc(GEMINI_RPC.RENAME_NOTEBOOK, payload, {
      sourcePath: `/notebook/${stripNotebookPrefix(id)}`,
    });

    const updatedMeta = structuredClone(cachedMeta);
    updatedMeta[0] = String(newFullPath).trim();
    this._notebookMetaCache.set(id, updatedMeta);

    return { id, name: updatedMeta[0] };
  }

  /**
   * Move or reassign a chat into a Notebook, or pass `null` to remove back to Uncategorized.
   */
  async moveChatToNativeFolder(chatId, folderId) {
    const prefixedChatId = ensureChatPrefix(chatId);
    const targetId = folderId ? ensureNotebookPrefix(folderId) : null;
    const payload = buildMoveChatPayload(prefixedChatId, targetId);

    await this._rpc(GEMINI_RPC.MOVE_CHAT, payload, {
      sourcePath: `/app/${stripChatPrefix(prefixedChatId)}`,
    });

    return { id: prefixedChatId, projectId: targetId };
  }

  /**
   * Delete a Notebook via `Nwkn9` (WARNING: permanently deletes chats & NotebookLM sources inside it).
   */
  async deleteNativeFolder(folderId) {
    const id = ensureNotebookPrefix(folderId);
    await this._rpc(GEMINI_RPC.DELETE_NOTEBOOK, buildDeleteNotebookPayload(id), {
      sourcePath: `/notebook/${stripNotebookPrefix(id)}`,
    });
    this._notebookMetaCache.delete(id);
  }

  /**
   * Observe sidebar chat list changes using stable non-hashed selectors.
   * @param {() => void} onChange
   * @returns {() => void} cleanup function
   */
  observeChanges(onChange) {
    const target = document.querySelector('conversations-list[data-test-id="all-conversations"]');
    if (!target) {
      return () => {};
    }

    let debounceTimer = null;
    const notify = () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => onChange(), 300);
    };

    const observer = new MutationObserver(notify);
    observer.observe(target, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-conversation-id", "href", "aria-label"],
      characterData: true,
    });

    return () => {
      clearTimeout(debounceTimer);
      observer.disconnect();
    };
  }

  // BaseAdapter contract bindings
  async listChats() {
    return this.fetchAllChats();
  }

  async listProjects() {
    return this.fetchNativeFolders();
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
