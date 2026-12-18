# Universal AI Chat Organizer — Gemini Implementation Technical Reference

> **Scope:** Complete, self-contained technical reference for the Google Gemini (`https://gemini.google.com`) vertical slice of the Universal AI Chat Organizer Chrome MV3 extension.
> **Baseline Build:** `boq_gemini-web-uiserver_20261216.15_p0` (captured 2026-12-17; see `docs/gemini-freq-capture.md`).
> **Privacy Note:** All tokens, session IDs, chat IDs, notebook UUIDs, and cursors in this document are placeholders (`<AT_TOKEN>`, `<SESSION_ID>`, `<CHAT_ID>`, `<NOTEBOOK_UUID>`, `<CURSOR>`).

---

## 1. Overview & Architecture Diagram

The Universal AI Chat Organizer is a **zero-backend, zero-database, zero-build** Manifest V3 Chrome extension. Instead of storing folder hierarchies in an external database or `chrome.storage`, it encodes nested folders directly in each platform's native Project/Notebook names using the delimiter `" / "` (space-slash-space).

- **Source of truth:** Native Gemini Notebooks (`notebooks/<NOTEBOOK_UUID>`).
- **UI isolation:** All extension UI renders inside an open Shadow DOM (`attachShadow({ mode: "open" })`) so host CSS cannot break the drawer and extension CSS cannot leak into Gemini's sidebar.
- **Adapter Pattern:** `core/tree.js`, `core/search.js`, `core/actions.js`, and `core/ui.js` are 100% platform-agnostic and interact with Gemini strictly through `adapters/geminiAdapter.js` (extending `adapters/baseAdapter.js`).

```mermaid
sequenceDiagram
    participant UI as core/ui.js (Shadow DOM Drawer)
    participant Queue as core/actions.js (Throttled Queue)
    participant Adapter as adapters/geminiAdapter.js (Isolated World)
    participant Bridge as adapters/geminiMainBridge.js (MAIN World)
    participant Gemini as POST /_/BardChatUi/data/batchexecute
    participant Backend as Gemini & NotebookLM Backend

    UI->>Queue: User action (move, rename, create, safe-delete)
    Queue->>Queue: Check capabilities (moveIsOneWay, deleteDeletesChats)
    Queue->>Adapter: Sequential call (400-800 ms randomized delay)
    Adapter->>Bridge: window.postMessage(TOKENS_REQ)
    Bridge-->>Adapter: window.postMessage(TOKENS_RES: SNlM0e, FdrFJe, cfb2h)
    Adapter->>Gemini: POST f.req=[[[rpcId, payload]]] & at=<AT_TOKEN> (credentials: include)
    Gemini->>Backend: Mutate Notebook / Chat assignment
    Backend-->>Gemini: Synced across Gemini & NotebookLM
    Gemini-->>Adapter: )]}' + length-prefixed wrb.fr JSON frames
    Adapter-->>Queue: Normalized result
    Queue-->>UI: Progress update & tree refresh
```

---

## 2. Features & Functionalities Unique to Gemini

### Capability Flags (`adapters/geminiAdapter.js`)
- `moveIsOneWay: false` — Gemini allows freely moving chats into a Notebook, reassigning them directly from Notebook A to Notebook B, and removing them back to Uncategorized. No one-way move warning modal is required.
- `deleteDeletesChats: true` — **Verified destructive behavior.** Deleting a Gemini Notebook permanently deletes all chats and sources inside it.
- `supportsCreateProject: true`, `supportsRenameProject: true`, `supportsDeleteProject: true`.
- `requestDelayMs: 500` — Adapter-level pacing metadata (note: `core/actions.js` currently enforces a randomized `400–800 ms` delay via `minDelayMs`/`maxDelayMs`; see Discrepancies).

### Unified Move / Reassign / Remove (`MUAZcd`)
- **Assign (`null` → `notebooks/<UUID>`):** Removes the chat from Gemini's sidebar `All` (`Recent chats`) list and places it inside `/notebook/<UUID>`.
- **Direct Reassignment (`notebooks/<UUID_A>` → `notebooks/<UUID_B>`):** Handled in a single `MUAZcd` call by updating slot index `7` of the third tuple element.
- **Remove back to Uncategorized (`notebooks/<UUID>` → `null`):** Same `MUAZcd` RPC with only `["c_<CHAT_ID>"]` in the third element. Executes immediately without a confirmation dialog and restores the chat to the sidebar `All` list.

### NotebookLM Cross-Sync & Destructive Delete Warning
Gemini Notebooks are synced with **NotebookLM**. When the extension is disabled or uninstalled, folders remain intact as flat native Notebooks named with `" / "` (e.g., `Work / Engineering / Frontend`) in both Gemini and NotebookLM.

**Verified verbatim delete dialog text on Gemini:**
> **Heading:** `Delete notebook everywhere?`
> **Body:** `This notebook, including all sources and chats, will be permanently deleted from both Gemini and NotebookLM. To save any chats, you can move them first.`
> **Buttons:** `Delete everywhere` | `Cancel`

Live `[TEST-EXT]` verification confirmed that clicking **Delete everywhere** permanently removed both the Notebook and its contained chat from `MaZiqc` and `GEMINI_WEB_GRAPHQL`.

### Safe-Delete Evacuation Flow (`core/actions.js` + `core/ui.js`)
Because `deleteDeletesChats: true`, deleting a Notebook presents two explicit modes in the Shadow DOM modal:
1. **Default (`move-then-delete`):** *"Move N chat(s) to Uncategorized first, then delete Notebook (NotebookLM sources inside it will still be deleted)"* — sequentially calls `adapter.moveChat(chatId, null)` for each chat in the folder with `400–800 ms` randomized delays, then calls `adapter.deleteProject(projectId)`.
2. **Secondary (`delete-all`):** *"Delete Notebook and all chats permanently"* — requires checking an explicit double-confirmation checkbox before the red **Delete Notebook & chats** button becomes enabled.

### Metadata-Preserving Rename Constraint (`kHv0Vd`)
Unlike simple title-only rename APIs, Gemini's `kHv0Vd` RPC submits the **full Notebook metadata tuple** (title, description/instructions, flags, emoji, etc.). To prevent clobbering existing Notebook settings:
- `fetchNativeFolders()` (`CNgdBe`) caches a cloned copy of each Notebook's raw metadata array (`nb[1]`) in `this._notebookMetaCache`.
- `renameNativeFolder()` **refuses** to execute if cached metadata is missing for that Notebook ID, prompting a refresh first.
- `buildRenameNotebookPayload()` clones the cached metadata and updates only index `0` (`newTitle`).

### Virtual Parent Materialization & Branch Renames (`core/tree.js` + `core/actions.js`)
- **Virtual parents:** If only `Work / Engineering / Frontend` exists as a native Notebook, `buildTree()` synthesizes virtual parent nodes `Work` and `Work / Engineering` (`isVirtual: true`, `projectId: null`).
- **Materialization:** Dragging or bulk-moving a chat onto a virtual parent automatically calls `oMH3Zd` (`createProject`) to materialize the real Notebook first, then moves the chat(s) into it via `MUAZcd`.
- **Sibling-prefix-safe branch renames:** `planBranchRename()` matches only `name === oldPath` or `name.startsWith(oldPath + " / ")`, so renaming `Work` renames `Work / Engineering / Frontend` without touching `Workshop` or `Work2`. Raw `/` in user input is sanitized to ` - ` by `sanitizeSegment()`.

---

## 3. Auth, Session & CSP Workarounds (Why It Works)

### Required Tokens & Headers for `batchexecute`
Same-origin Google session cookies (`credentials: "include"`) are necessary but **not sufficient** for `batchexecute`. Every `POST /_/BardChatUi/data/batchexecute` call also requires:
- **`at` (form body):** CSRF token from `window.WIZ_global_data.SNlM0e`
- **`f.sid` (query param):** Session ID from `window.WIZ_global_data.FdrFJe`
- **`bl` (query param):** Boq build label from `window.WIZ_global_data.cfb2h`
- **Headers:** `content-type: application/x-www-form-urlencoded;charset=utf-8` and `x-same-domain: 1`
- **Not used:** Neither `SAPISIDHASH` nor `Authorization` headers are sent.

### Why `"world": "MAIN"` + `window.postMessage` Instead of Inline `<script>` Injection
Gemini enforces a strict Content Security Policy (CSP) that blocks inline `<script>` injection from isolated content scripts. Manifest V3 solves this cleanly by declaring `adapters/geminiMainBridge.js` in `manifest.json` with `"world": "MAIN"` scoped strictly to `https://gemini.google.com/*`. The isolated-world `GeminiAdapter` requests tokens via a namespaced `window.postMessage`, and both sides validate `event.source === window` and `window.location.origin`.

### `batchexecute` vs. `GEMINI_WEB_GRAPHQL`
| Aspect | `batchexecute` (All CRUD & Move Ops) | `GEMINI_WEB_GRAPHQL` (`Search chats` only) |
|---|---|---|
| **Method** | `POST` | `GET` |
| **Cookies** | `credentials: "include"` | `credentials: "include"` |
| **Custom Headers** | `x-same-domain: 1`, `application/x-www-form-urlencoded` | `accept: application/json` |
| **Page Tokens** | Required: `at`, `f.sid`, `bl` (`WIZ_global_data`) | Not used; requires persisted `query_signature` hash |
| **Used by Adapter?** | **Yes** (all 6 wired RPCs) | **No** (read-only discovery reference only) |

---

## 4. Complete `batchexecute` Protocol & RPC Reference

- **Baseline:** Captured 2026-12-17 on build `boq_gemini-web-uiserver_20261216.15_p0` (`docs/gemini-freq-capture.md`).
- **Request Envelope:** `f.req = [[[RPC_ID, "<JSON-string of inner args>", null, "generic"]]]` & `at = <AT_TOKEN>`.
- **Response Framing:** Prefixed with anti-XSSI guard `)]}'\n\n`, followed by alternating byte-length lines and JSON chunk arrays containing `["wrb.fr", "<RPC_ID>", "<JSON-string payload>", null, null, null, "generic"]`.
- **ID Normalization:**
  - Chat IDs: `c_<CHAT_ID>` (URL slug strips `c_` → `https://gemini.google.com/app/<CHAT_ID>`)
  - Notebook IDs: `notebooks/<NOTEBOOK_UUID>` (UI route strips `notebooks/` → `/notebook/<NOTEBOOK_UUID>`)
- **Move Field Mask:** `[["bot_id","bot_project_metadata"]]`.

### Wired RPCs (6 Total)

| RPC ID | Action | Verified `f.req` Inner Args | Response Paths |
|---|---|---|---|
| `MaZiqc` | List chats (Page 1) | `[26,null,[null,null,1,null,null,null,null,null,null,1]]` | `data[1]` = next cursor or `null` *(unverified when non-null)*; `data[2][i]`: `[0]`=chatId (`c_...`), `[1]`=title, `[5]`=`[sec,nanos]`, `[7]`=notebookId or `null`, `[21]`=lastResponseId |
| `MaZiqc` | List chats (Page 2+) | `[20,"<CURSOR>",[null,null,1,null,null,null,null,null,null,1]]` | Same as Page 1 |
| `MaZiqc` | Post-delete refresh | `[1,"<CURSOR>",[null,null,1,null,null,null,null,null,null,1]]` | Same as Page 1 |
| `CNgdBe` | List Notebooks | Primary candidate: `[2,["en"],0,null,[2]]` (also observed: `[2,["en"],0]`, `[1,["en"],0]`) | `data[2][i]`: `[0]`=`notebooks/<NOTEBOOK_UUID>`, `[1][0]`=name, `[1]`=raw metadata tuple |
| `oMH3Zd` | Create Notebook (blank) | `[["<TITLE>","",null,null,null,null,null,null,0,null,1,null,null,null,null,null,[2,null,null,null,1]]]` | `data[0]`=`notebooks/<NOTEBOOK_UUID>`, `data[1]`=`true` |
| `kHv0Vd` | Rename Notebook | `["notebooks/<NOTEBOOK_UUID>",["<NEW_TITLE>","","",null,null,null,null,null,0,0,1,null,[null,null,0,1,0],null,null,0,[2,null,null,null,1],null,["📔",null,null,null,null,null,1]]]` | `[true]` |
| `MUAZcd` | Assign / Reassign Chat | `[null,[["bot_id","bot_project_metadata"]],["c_<CHAT_ID>",null,null,null,null,null,null,"notebooks/<NOTEBOOK_UUID>",null,null,null,null,null,[2]]]` | `data[1][0]`=`c_<CHAT_ID>`, `data[1][7]`=`notebooks/<NOTEBOOK_UUID>` |
| `MUAZcd` | Remove Chat (Uncategorized) | `[null,[["bot_id","bot_project_metadata"]],["c_<CHAT_ID>"]]` | `data[1][0]`=`c_<CHAT_ID>`, `data[1][7]`=`null` |
| `Nwkn9` | Delete Notebook | `["notebooks/<NOTEBOOK_UUID>"]` | `[]` |

### Reference Only (Unwired RPCs — Do NOT Wire)
- `GzXR5e` (delete individual chat): `["c_<CHAT_ID>"]`
- `qWymEb` (auxiliary call alongside chat delete): `["c_<CHAT_ID>",[1,null,0,1]]`

---

## 5. The Code That Made It Possible (Annotated Excerpts)

### `manifest.json`
Declares the `"world": "MAIN"` bridge scoped strictly to `https://gemini.google.com/*` and exposes `core/*` and `adapters/*` via `web_accessible_resources` for zero-build dynamic `import()`. Note that no `host_permissions` are needed because `GeminiAdapter` runs same-origin on `gemini.google.com` with `credentials: "include"`.

```json
{
  "manifest_version": 3,
  "name": "Universal AI Chat Organizer",
  "version": "0.1.0",
  "content_scripts": [
    {
      "matches": ["https://gemini.google.com/*"],
      "js": ["adapters/geminiMainBridge.js"],
      "world": "MAIN",
      "run_at": "document_idle"
    },
    {
      "matches": ["https://gemini.google.com/*", "http://localhost/*", "http://127.0.0.1/*"],
      "js": ["contentLoader.js"],
      "run_at": "document_idle"
    }
  ],
  "web_accessible_resources": [
    {
      "resources": ["core/*", "adapters/*"],
      "matches": ["<all_urls>"]
    }
  ]
}
```

### `adapters/geminiMainBridge.js`
Runs in Gemini's `MAIN` world to read `window.WIZ_global_data` safely without violating CSP, replying only to same-window namespaced messages.

```javascript
(() => {
  if (window.__AI_CHAT_ORGANIZER_GEMINI_BRIDGE__) return;
  window.__AI_CHAT_ORGANIZER_GEMINI_BRIDGE__ = true;

  const REQUEST_TYPE = "AI_CHAT_ORGANIZER_GEMINI_TOKENS_REQ";
  const RESPONSE_TYPE = "AI_CHAT_ORGANIZER_GEMINI_TOKENS_RES";

  function readWizTokens() {
    const wiz = window.WIZ_global_data ?? {};
    return {
      at: wiz.SNlM0e ?? null,
      fSid: wiz.FdrFJe ?? null,
      bl: wiz.cfb2h ?? null,
      hl: document.documentElement?.lang || "en",
    };
  }

  window.addEventListener("message", (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.type !== REQUEST_TYPE) return;

    window.postMessage(
      { type: RESPONSE_TYPE, requestId: data.requestId, tokens: readWizTokens() },
      window.location.origin
    );
  });
})();
```

### `adapters/geminiProtocol.js`
Pure, Node-testable protocol module handling prefix normalization, `f.req` encoding, anti-XSSI `)]}'` / `wrb.fr` parsing, and all 6 RPC payload builders (including metadata-preserving `buildRenameNotebookPayload`).

```javascript
export function buildBatchExecuteBody(rpcId, payloadArray, atToken) {
  const envelope = [[[rpcId, JSON.stringify(payloadArray), null, "generic"]]];
  const params = new URLSearchParams();
  params.set("f.req", JSON.stringify(envelope));
  if (atToken) params.set("at", String(atToken));
  return params.toString();
}

export function parseBatchExecuteResponse(rawText, rpcId) {
  if (!rawText || typeof rawText !== "string") return null;
  const cleaned = rawText.replace(/^\)\]\}'\s*/, "");
  const matches = [];
  for (const line of cleaned.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || /^\d+$/.test(trimmed)) continue;
    let parsedLine;
    try { parsedLine = JSON.parse(trimmed); } catch { continue; }
    if (!Array.isArray(parsedLine)) continue;
    for (const entry of parsedLine) {
      if (Array.isArray(entry) && entry[0] === "wrb.fr" && entry[1] === rpcId) {
        const innerRaw = entry[2];
        matches.push(typeof innerRaw === "string" ? JSON.parse(innerRaw) : (innerRaw ?? null));
      }
    }
  }
  return matches.find((m) => m !== null) ?? matches[0] ?? null;
}

export function buildRenameNotebookPayload(notebookId, newTitle, rawNotebookMeta = null) {
  const cleanTitle = String(newTitle ?? "").trim();
  const metaTuple = Array.isArray(rawNotebookMeta) && rawNotebookMeta.length > 0
    ? structuredClone(rawNotebookMeta)
    : createDefaultRenameTuple(cleanTitle);
  metaTuple[0] = cleanTitle;
  return [ensureNotebookPrefix(notebookId), metaTuple];
}

export function buildMoveChatPayload(chatId, notebookId = null) {
  const prefixedChatId = ensureChatPrefix(chatId);
  const fieldMask = [["bot_id", "bot_project_metadata"]];
  if (!notebookId) return [null, fieldMask, [prefixedChatId]];
  return [
    null,
    fieldMask,
    [prefixedChatId, null, null, null, null, null, null, ensureNotebookPrefix(notebookId), null, null, null, null, null, [2]],
  ];
}
```

### `adapters/geminiAdapter.js`
Implements `BaseAdapter` with `deleteDeletesChats: true`, cursor-guarded `fetchAllChats()`, `CNgdBe` metadata caching, safe `renameNativeFolder()` refusal, unified `MUAZcd` move/remove, `Nwkn9` delete, and `observeChanges()`.

```javascript
async fetchAllChats() {
  const chatsById = new Map();
  const seenCursors = new Set();
  let cursor = null;

  for (let page = 0; page < this.maxPages; page++) {
    const data = await this._rpc(GEMINI_RPC.LIST_CHATS, buildListChatsPayload({ cursor }), { sourcePath: "/app" });
    const entries = Array.isArray(data?.[2]) ? data[2] : [];
    for (const entry of entries) {
      if (!Array.isArray(entry) || !entry[0]) continue;
      const id = ensureChatPrefix(entry[0]);
      chatsById.set(id, {
        id,
        title: String(entry[1] ?? "Untitled").trim(),
        projectId: typeof entry[7] === "string" ? ensureNotebookPrefix(entry[7]) : null,
        url: `https://gemini.google.com/app/${stripChatPrefix(id)}`,
      });
    }
    const nextCursor = typeof data?.[1] === "string" && data[1].length > 0 ? data[1] : null;
    if (!nextCursor || seenCursors.has(nextCursor)) break;
    seenCursors.add(nextCursor);
    cursor = nextCursor;
  }
  return Array.from(chatsById.values());
}

async renameNativeFolder(folderId, newFullPath) {
  const id = ensureNotebookPrefix(folderId);
  const cachedMeta = this._notebookMetaCache.get(id);
  if (!cachedMeta) {
    throw new Error(`Refusing to rename ${id} without cached Notebook metadata.`);
  }
  const payload = buildRenameNotebookPayload(id, newFullPath, cachedMeta);
  await this._rpc(GEMINI_RPC.RENAME_NOTEBOOK, payload, { sourcePath: `/notebook/${stripNotebookPrefix(id)}` });
  const updatedMeta = structuredClone(cachedMeta);
  updatedMeta[0] = String(newFullPath).trim();
  this._notebookMetaCache.set(id, updatedMeta);
  return { id, name: updatedMeta[0] };
}
```

### `core/actions.js` & `core/ui.js` (Safe-Delete Evacuation)
When `adapter.capabilities.deleteDeletesChats` is `true`, `core/actions.js` prompts with `safeDeleteOptions` and, in the default `"move-then-delete"` mode, sequentially evacuates all chats to `null` (Uncategorized) with `400–800 ms` delays before calling `adapter.deleteProject(projectId)`. In `"delete-all"` mode, `core/ui.js` requires the double-confirmation checkbox before enabling the destructive button.

### `core/bootstrap.js`
Selects `GeminiAdapter` on `gemini.google.com` and falls back to `MockAdapter` strictly in `dev/preview.html`, wiring `adapter.observeChanges()` to `ui.refresh()`.

```javascript
export function selectAdapterForLocation(loc = window.location) {
  const host = String(loc?.hostname ?? "").toLowerCase();
  const pathname = String(loc?.pathname ?? "").toLowerCase();
  if (host === "gemini.google.com") return new GeminiAdapter();
  if (pathname.endsWith("/dev/preview.html") || pathname.endsWith("preview.html")) return new MockAdapter();
  return null;
}
```

---

## 6. Stable DOM Selectors & SPA Observation

Hashed/obfuscated CSS classes (e.g., `.css-xxxx`) are never used. `GeminiAdapter.observeChanges()` scopes its `MutationObserver` (300 ms debounce) to:
- **Target container:** `conversations-list[data-test-id="all-conversations"]` (avoids duplicate responsive sidebar DOM rendered for viewports `< 785px`).
- **Observed mutations:** `childList: true`, `subtree: true`, `attributes: true` (`attributeFilter: ["data-conversation-id", "href", "aria-label"]`), `characterData: true`.
- **Other documented stable selectors:** `side-navigation-content`, `expandable-section[storagekey="notebooks"]`, `gem-nav-list-item[data-test-id="conversation"][data-conversation-id="c_<id>"]`, `a[href="/app/<id>"]`, `span.title-text`, and `aria-current="page"`.

---

## 7. Testing, Edge Cases & Known Status

### Unit Tests (`node --test`)
- **`tests/geminiProtocol.test.mjs` (6 tests):** Prefix normalization (`c_`, `notebooks/`), `buildBatchExecuteBody` (`f.req` + `at`), `parseBatchExecuteResponse` (`)]}'` + `wrb.fr`), `MUAZcd` assign vs. remove payloads, `kHv0Vd` metadata preservation without mutating the cached array, and `MaZiqc`/`CNgdBe`/`oMH3Zd`/`Nwkn9` payload shapes.
- **`tests/tree.test.mjs` (6 tests):** Delimiter splitting, `/` → ` - ` sanitization, path joining, virtual parent detection & chat count rollups, sibling-prefix-safe `planBranchRename`, and virtual parent materialization.
- **Last run:** `12 passed, 0 failed`.

### Status of Unverified Assumptions & Latency Notes
1. **`MaZiqc` next-page cursor response path (`UNVERIFIED`):** `fetchAllChats()` reads `data[1]` as a string cursor. Because the `f.req` capture recorded request bodies only (and the earlier read-only account had 7 chats), a live multi-page response (>26 chats) is needed to confirm whether `data[1]` is a bare string or nested array.
2. **`CNgdBe` (15-element) → `kHv0Vd` (19-element) metadata mapping (`UNVERIFIED`):** `CNgdBe` returned 15 elements in `nb[1]`, whereas `kHv0Vd` sent 19 elements. Passing `CNgdBe`'s `nb[1]` directly to `kHv0Vd` on a real Notebook with custom instructions/sources has not yet been tested live (if `kHv0Vd` rejects the 15-element shape, `renameNativeFolder` should fetch `HcT8bb` first).
3. **`CNgdBe` primary variant (`UNVERIFIED LIVE`):** `fetchNativeFolders()` sends `[2, [locale], 0, null, [2]]`; verify on live extension load that `data[2]` returns the populated Notebook list.
4. **Pagination & pacing:** `MaZiqc` fetches 26 chats on page 1 and 20 per subsequent page, capped at `maxPages = 50` (~1,006 chats) with a `seenCursors` loop guard. Bulk mutations run sequentially with a `400–800 ms` randomized delay.

---

## 8. Maintenance, Re-Capture & Porting Checklist

### Debugging & Re-Capture Playbook
If a future Gemini web build changes an `rpcid` or tuple index:
1. Prefer **Chrome DevTools → Network** (filtering for `batchexecute` and inspecting the **Payload** tab's decoded `f.req`) or **`chrome-devtools-mcp`** over post-load JS monkey-patching, because Boq/Closure apps may cache `window.fetch` / `XMLHttpRequest` references early during bootstrap.
2. If using an in-page console hook, **never reload the tab mid-capture** (reloading wipes the hook and `window.__geminiCaptured`).
3. Always test write mutations strictly on `[TEST-EXT]` items and clean them up afterward.

### Reusable Core vs. Platform-Specific Adapter Work (ChatGPT, Grok, Claude)
- **100% Reusable (no changes needed):** `core/tree.js`, `core/search.js`, `core/actions.js`, `core/ui.js`, `adapters/baseAdapter.js`.
- **Swap per platform:**
  - New `adapters/<platform>Protocol.js` + `adapters/<platform>Adapter.js` (and `MAIN`-world bridge only if tokens live in page JS globals).
  - Set platform capabilities (`Claude`: `moveIsOneWay: true`; `Grok`: blank instructions & zero files on `grok.com`; `ChatGPT`: native Projects endpoints).
  - Register host match in `manifest.json` and `selectAdapterForLocation()` in `core/bootstrap.js`.

### Safari WebExtension Portability Note
To port to Safari later:
- Normalize extension APIs via `const ext = globalThis.browser ?? globalThis.chrome;`.
- Bundle `contentLoader.js` + ES module imports into a single content script using `esbuild` (Safari's `web_accessible_resources` dynamic `import()` behavior is stricter than Chrome's).
- Convert the MV3 directory using Apple's `xcrun safari-web-extension-converter`.
