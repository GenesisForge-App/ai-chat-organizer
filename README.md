# Universal AI Chat Organizer

A zero-backend, zero-database, zero-build **Manifest V3 Chrome extension** that adds nested virtual folders, fuzzy search, drag-and-drop, and bulk organization across **Google Gemini**, **Claude (Chat & Claude Code)**, **Grok**, and **ChatGPT** — using each platform's own native Projects, Notebooks, or Sections as the sole source of truth.

---

## Core Design & Architecture

- **Zero external backend / zero database:** Nested hierarchies are encoded directly into native Project/Notebook/Section names using the delimiter `" / "` (space-slash-space), e.g., `Work / Engineering / Frontend`. If you disable or uninstall the extension, every folder remains intact natively on the platform.
- **Input sanitization:** User-entered raw `/` characters are sanitized to ` - ` before writing to any platform.
- **Shadow DOM UI isolation:** The entire drawer UI lives inside `attachShadow({ mode: "open" })` so host CSS cannot break the panel and extension CSS cannot break host sidebars.
- **Click-to-open lazy lifecycle:** Visiting a supported AI site runs **zero** background API calls and injects **zero** UI until you click the Chrome toolbar icon (click again, click `✕`, or press `Escape` to unmount and disconnect all observers).
- **Strict Adapter Pattern:** `core/tree.js`, `core/search.js`, `core/actions.js`, `core/ui.js`, and `core/security.js` are 100% platform-agnostic. Platform quirks live strictly inside `adapters/*`.

```mermaid
flowchart LR
    BG["background.js (MV3 Service Worker)"] -->|"AI_CHAT_ORGANIZER_TOGGLE"| BOOT["core/bootstrap.js (Lazy Toggle & SPA Router)"]
    BOOT --> UI["core/ui.js (Shadow DOM Drawer)"]
    UI --> TREE["core/tree.js (' / ' Delimiter Engine)"]
    UI --> SEARCH["core/search.js (Fuzzy Search & Multi-Select)"]
    UI --> ACTIONS["core/actions.js (Throttled Queue & Safe-Delete)"]
    ACTIONS --> ADAPTER["adapters/*Adapter.js (BaseAdapter)"]
    ADAPTER --> PROTO["adapters/*Protocol.js (Pure URL/Payload/Normalizers)"]
    PROTO --> API["Platform Native Web APIs (Same-Origin Fetch)"]
```

---

## Supported Platforms & Capability Matrix

| Platform | Host / Scope | Native Backing Store | `moveIsOneWay` | `deleteDeletesChats` | Special Safety / Auth Notes |
|---|---|---|---|---|---|
| **Google Gemini** | `gemini.google.com` | Notebooks (`batchexecute`) | `false` | `true` | Uses `"world": "MAIN"` bridge (`geminiMainBridge.js`) to read `WIZ_global_data` (`SNlM0e`, `FdrFJe`, `cfb2h`). Safe-delete evacuates chats first (NotebookLM sources still deleted). |
| **Claude (Chat)** | `claude.ai` (`/`, `/new`, `/chat/*`, `/projects`, `/project/*`) | Classic Chat Projects (`/api/organizations/<ORG_ID>/projects`) | `false` | `true` | Reads `lastActiveOrg` cookie (`/api/organizations` fallback). Batch moves via `move_many` (50/chunk). Safe-delete evacuates chats first (Project files/instructions still deleted). |
| **Claude Code** | `claude.ai/code*` | Native Sections (`user_settings` → `ccd/dframe-store`) | `false` | `false` | Strictly isolated from Claude Chat via SPA mode switching. Serialized optimistic-locking `PUT` (`if-match: sha256:...`) with 412/409 retry; preserves `mode: "cowork"` entries. |
| **Grok** | `grok.com` (never `x.com`) | Workspaces (`/rest/workspaces`) | `false` | `false` | Always creates blank Projects (`{ name, kind }`). Unassigns all chats before deleting a Project to prevent Grok's dangling-`workspaceId` 404 bug. |
| **ChatGPT** | `chatgpt.com` | Projects (`g-p-*`, `gizmo_type: "snorlax"`) | `false` | `true` | Bearer token from same-origin `GET /api/auth/session` (refreshes once on 401). Full-object `PATCH` rename preserves cached instructions/emoji/theme. Safe-delete evacuates chats first (Library files preserved). |

---

## Repository Structure

```text
├── manifest.json                 # MV3 manifest (least-privilege 4 origins, no "tabs" perm)
├── background.js                 # Stateless toolbar click toggle
├── contentLoader.js              # Non-module shim importing core/bootstrap.js
├── icons/                        # icon.svg + icon16/32/48/128.png
├── core/
│   ├── bootstrap.js              # Lazy toggle controller, host/mode routing, SPA watcher
│   ├── tree.js                   # " / " parser, virtual parents, sibling-safe branch rename
│   ├── search.js                 # Client-side fuzzy/substring search + multi-select
│   ├── actions.js                # Sequential 400–800 ms throttled queue & safe-delete flow
│   ├── security.js               # Same-origin / relative navigation URL sanitizer
│   └── ui.js                     # Self-contained Shadow DOM drawer & confirmation modal
├── adapters/
│   ├── baseAdapter.js            # Abstract contract & DEFAULT_CAPABILITIES
│   ├── mockAdapter.js            # 40-chat fixture for local preview & unit tests
│   ├── geminiProtocol.js / geminiAdapter.js / geminiMainBridge.js
│   ├── claudeProtocol.js / claudeAdapter.js
│   ├── claudeCodeProtocol.js / claudeCodeAdapter.js
│   ├── grokProtocol.js / grokAdapter.js
│   └── chatgptProtocol.js / chatgptAdapter.js
├── tests/                        # Node native test runner suites (*.test.mjs)
├── dev/preview.html              # Zero-build local UI sandbox using MockAdapter
└── docs/                         # Sanitized endpoint specs & capture notes per platform
```

---

## Local Setup, Testing & Preview

### 1. Run Unit Tests
Requires Node.js 18+ (zero `npm install` needed):
```bash
node --test
```

### 2. Local UI Preview (Mock Data)
Serve the repository root with any static server and open `/dev/preview.html`:
```bash
python3 -m http.server 8080
# Open http://localhost:8080/dev/preview.html
```

### 3. Load Unpacked in Chrome
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select this repository root.
3. Visit any supported AI platform and click the **AI Chat Organizer** toolbar icon to toggle the drawer.

---

## How to Extend to a New AI Interface

Adding a new platform (e.g., Perplexity, Poe, Le Chat, DeepSeek) requires **zero changes to `core/tree.js`, `core/search.js`, or `core/ui.js`** as long as the platform exposes native folders/projects/spaces.

### Step 1: Endpoint & DOM Discovery (`docs/<platform>-capture.md`)
Follow strict safety guardrails — **never mutate real user chats or folders**. Use only throwaway items prefixed `[TEST-EXT]` and delete them afterward. Document:
1. **Auth & headers:** Does same-origin `fetch(..., { credentials: "include" })` work from an isolated content script? Or do you need a session endpoint (like ChatGPT's `/api/auth/session`) or a `"world": "MAIN"` bridge (like Gemini's `WIZ_global_data`)?
2. **List Chats:** URL, pagination (`offset` vs `cursor` vs `pageToken`), and whether filed chats appear in the main list with a folder ID or require per-folder fetches.
3. **List / Create / Rename / Delete Folders:**
   - Ensure Create creates a **blank** organizational folder (no instructions, no attached files).
   - Verify whether Rename is a **partial** `PATCH`/`PUT` (`{ name }`) or a **full-object** upsert (if full-object, you MUST cache existing metadata on list and refuse rename if uncached).
4. **Move / Reassign / Remove Chat:**
   - Test standalone → Folder A, direct Folder A → Folder B, and Folder B → standalone.
   - Set `moveIsOneWay: true` if unassigning/reassigning is impossible.
5. **Delete Behavior:**
   - Open the native delete dialog with a `[TEST-EXT]` chat inside, record the verbatim warning, and verify whether the chat survives or is deleted (`deleteDeletesChats: true` vs `false`).
   - Check for platform quirks (e.g., Grok leaves dangling `workspaceId` references unless chats are unassigned first).
6. **Sidebar DOM (`observeChanges`):**
   - Identify a **stable, non-hashed** sidebar container selector (`nav[aria-label=...]`, `[data-testid=...]`, `role`, `href` prefixes). Never fall back to `document.body` (which would cause feedback loops with our own Shadow DOM).

### Step 2: Build the Pure Protocol Layer (`adapters/<platform>Protocol.js`)
Keep all URL builders, payload builders, header builders, response normalizers, pagination helpers, and error classifiers in a **pure JS file with zero DOM or `fetch` dependencies**.
- Normalize folders to `{ id, name, ... }` and chats to `{ id, title, url, projectId, nativeFolderId, updatedAt }`.
- Write unit tests in `tests/<platform>Protocol.test.mjs` covering every builder, normalizer, pagination stop condition, metadata preservation (if full-object rename), and error classifier.

### Step 3: Implement the Adapter (`adapters/<platform>Adapter.js`)
Extend `BaseAdapter` (`adapters/baseAdapter.js`) and set accurate `capabilities`:
```javascript
super({
  id: "myplatform",
  name: "My Platform",
  capabilities: {
    moveIsOneWay: false,
    deleteDeletesChats: true,
    supportsCreateProject: true,
    supportsRenameProject: true,
    supportsDeleteProject: true,
    folderTerm: "Space",
    retainedAssetsWarning: "Space instructions and files will still be deleted",
  },
});
```
Required implementation invariants:
- **Safe JSON parsing:** Always parse responses through a `try / catch` helper so HTML 502/429/Cloudflare error pages never crash `JSON.parse()` before your error classifier runs.
- **Loop-safe pagination:** Guard every paginated loop with a `seenCursors` / `seenOffsets` `Set` and a `maxPages` cap (e.g., 50–100).
- **Safe throttling:** Never fire unbounded `Promise.all` bursts for writes; let `core/actions.js` run sequential 400–800 ms throttled writes (or implement chunked `moveChats` / `renameProjectsBatch` if the platform supports atomic batch APIs).
- **Clean `observeChanges(onChange)`:** Debounce mutations (~300 ms) and return a cleanup function that calls `clearTimeout` and `observer.disconnect()`.

### Step 4: Wire Routing & Manifest
1. **`core/bootstrap.js`:** Import the new adapter, add the hostname match in `resolveAdapterKey()`, and add the `case` in `instantiateAdapter()`. If the host has multiple SPA modes (like Claude Chat vs. Claude Code), add its hostname to the `watchSpaNavigation` check.
2. **`manifest.json`:** Add `"https://<host>/*"` to `host_permissions`, `content_scripts` (`contentLoader.js`), and `web_accessible_resources.matches`. Only add a `"world": "MAIN"` entry if the platform requires reading page JS globals blocked by CSP.
3. **`tests/securityAndToggle.test.mjs` & `AGENTS.md`:** Add the new host to the manifest test assertion and document any non-negotiable platform safety rules in `AGENTS.md`.
4. Run `node --test` and verify all suites pass before live Chrome testing with `[TEST-EXT]` items.

---

## How to Maintain & Update for Future Platform Changes

Web AI platforms ship frontend updates frequently. Because every platform's wire format is isolated in `adapters/<platform>Protocol.js`, most breakages are small, localized fixes.

### Common Breakage Patterns & Where to Fix Them

| Symptom | Likely Cause | Where to Fix |
|---|---|---|
| `HTTP 400 / 422` on Create or Rename | Platform added a required field or switched from partial to full-object payload | Update payload builder in `adapters/<platform>Protocol.js` + test in `tests/<platform>Protocol.test.mjs` |
| `HTTP 401 / 403` on all calls | Auth header, cookie name, or beta header version changed (e.g. `anthropic-beta`, `SNlM0e` key) | Update header constant in `adapters/<platform>Protocol.js` or token reader in `*Adapter.js` / `*MainBridge.js` |
| Empty list or infinite pagination | Response wrapper key or cursor field name changed (e.g., `nextPageToken` → `cursor`) | Update normalizer / cursor extractor in `adapters/<platform>Protocol.js` |
| Drawer doesn't auto-refresh on new chat | Platform changed sidebar DOM container `aria-label` or `data-testid` | Update container selector in `adapters/<platform>Adapter.js` → `observeChanges()` |
| Extension fails to mount on a new route | Platform renamed a route (e.g. `/projects` → `/spaces`) | Update `resolveAdapterKey()` / `detectClaudeMode()` in `core/bootstrap.js` |

### Safe Re-Capture Playbook
1. Open the affected platform in Chrome and open **DevTools → Network** (filter by `Fetch/XHR`).
   - Prefer **DevTools Network → Payload / Response** over post-load JS `fetch` monkey-patching, since frameworks like Google Boq/Closure or Next.js can cache `window.fetch` references during initial boot.
   - If using an in-page console logger, **never reload the tab mid-capture** (reloading clears the hook).
2. Perform the broken action **strictly on `[TEST-EXT]` items** and clean them up afterward.
3. Update `docs/endpoints-<platform>.md` (redacting all tokens, cookies, real IDs, and personal titles), update `adapters/<platform>Protocol.js` + its unit tests, and run `node --test`.
4. Reload the unpacked extension at `chrome://extensions` and verify live with `[TEST-EXT]` items.

### Portability Note (Firefox / Safari)
- Core modules use zero build tools and standard ES modules.
- For **Safari WebExtensions**, normalize APIs with `const ext = globalThis.browser ?? globalThis.chrome;`, bundle `contentLoader.js` + module imports with `esbuild` (Safari's dynamic `import()` from `web_accessible_resources` is stricter than Chrome's), and wrap via `xcrun safari-web-extension-converter`.

---

## License & Trademark

- **License:** [GNU General Public License v3.0 (GPL-3.0)](LICENSE) — open for collaboration and contributions; any distributed modifications or forks must remain open-source under GPL-3.0 with original copyright and attribution notices intact.
- **Licensed Mark:** **`genesisforge.app`** and **Genesis Forge** are protected marks of Genesis Forge. See [NOTICE](NOTICE) for full attribution and trademark terms.
