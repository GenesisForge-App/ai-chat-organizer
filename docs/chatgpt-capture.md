# ChatGPT (`https://chatgpt.com`) — API & DOM Discovery Specification

> **Discovery Status:** Complete (`[TEST-EXT]` end-to-end API & DOM pass; all `[TEST-EXT]` Projects and chats deleted and verified clean).
> **Privacy:** All cookies, Bearer tokens, session/CSRF tokens, `oai-device-id` / `oai-did` values, real account/gizmo/chat IDs (`<ACCOUNT_ID>`, `<PROJECT_ID>`, `<CHAT_ID>`), and personal chat/Project titles are redacted.

> **Capture Note:** The built-in browser network monitor captures URLs, HTTP methods, request header names & static values, status codes, and response JSON structures, but omits outbound `POST`/`PATCH` request bodies. The 3 exact JSON request-body keys flagged in **Section 9 (Unverified Wire Bodies)** should be confirmed in DevTools Network before finalizing `adapters/chatgptAdapter.js`.

---

## Executive Summary & Verified Capabilities

| Capability | Value | Verified Behavior |
|---|---|---|
| `moveIsOneWay` | **`false`** | `PATCH /backend-api/conversation/<CHAT_ID>` supports moving standalone → Project A, direct reassignment Project A → Project B, and removal back to standalone (all with zero confirmation modals). |
| `deleteDeletesChats` | **`true`** | `DELETE /backend-api/gizmos/g-p-<PROJECT_ID>` permanently deletes the Project and all contained chats (verified live; `"Ping test"` disappeared from sidebar and `/backend-api/conversations`). |
| Safe-delete evacuation | **Supported** | Because `moveIsOneWay: false` and `deleteDeletesChats: true`, `core/actions.js`'s existing safe-delete evacuation flow works natively (evacuate chats first; note Project custom instructions are still deleted while Library files are preserved). |
| Sentinel / PoW headers | **Absent on CRUD** | Confirmed absent on all Project and conversation management routes (only triggered on `POST /backend-api/f/conversation` prompt generation). |
| `"world": "MAIN"` bridge | **Not needed** | Same-origin `fetch("/api/auth/session")` from the content script returns `accessToken` directly. |

---

## 1. Auth & Required Headers

- **Session Endpoint:** `GET https://chatgpt.com/api/auth/session` (`200 OK`)
  - **Bearer token path:** Root `response.accessToken` (alongside `account.id`, `user`, `sessionToken`, `expires`).
  - **Cookie-only verification:** Calling `GET /backend-api/conversations?limit=1&offset=0` with cookies only (omitting `Authorization: Bearer`) returned `200 OK` with empty `items: []` and `total: 0`. Therefore, **`Authorization: Bearer <accessToken>` is strictly required**.
- **Non-Standard Headers Observed on `/backend-api/*` CRUD Routes:**
  - `authorization: Bearer <REDACTED>`
  - `chatgpt-account-id: <ACCOUNT_ID>`
  - `oai-device-id: <REDACTED>`
  - `oai-did: <REDACTED>`
  - `oai-language: en-US`
  - `content-type: application/json` (on `POST`/`PATCH`)
  - *(Client-specific webview headers also seen in this environment: `originator`, `x-openai-codex-window-type`, `x-openai-web-frontend`, `x-openai-rate-limit-join-workspace`, `x-openai-rejoin-pro-cta`; `oai-client-version` observed on `/realtime/wm`.)*
- **Sentinel / PoW Headers:** Confirmed **absent** on `conversations`, `gizmos/snorlax/sidebar`, `gizmos/g-p-<PROJECT_ID>/conversations`, `POST /backend-api/projects`, `PATCH /backend-api/projects/<PROJECT_ID>`, `PATCH /backend-api/conversation/<CHAT_ID>`, and `DELETE /backend-api/gizmos/<PROJECT_ID>`.

---

## 2. List Standalone & Filed Chats (`GET /backend-api/conversations`)

- **Full URL & Query Params:**
  - `GET https://chatgpt.com/backend-api/conversations?offset=0&limit=20&order=updated&is_archived=false&is_starred=false&exclude_conversation_origin=tpp&expand=false&hide_snorlax=false` (`200 OK`)
- **Pagination:** Offset-based (`offset=0`, `offset=20`, `offset=40`, `limit=20`).
- **Filed-Chat Behavior:** With `hide_snorlax=false`, chats filed inside a Project **still appear** in `GET /backend-api/conversations` with `gizmo_id: "g-p-<PROJECT_ID>"` and `conversation_template_id: "g-p-<PROJECT_ID>"` (standalone chats have `null`). **No per-Project fan-out is required** for listing filed chats!
- **Response JSON Paths:**
  - Root: `items` (`Conversation[]`), `total` (`number`), `limit` (`number`), `offset` (`number`), `has_missing_conversations` (`boolean`).
  - Item (`items[]`):
    - `id`: `string` (`<CHAT_ID>` → standalone URL `/c/<CHAT_ID>`, project URL `/g/g-p-<PROJECT_ID>/c/<CHAT_ID>`)
    - `title`: `string`
    - `gizmo_id`: `string | null` (`"g-p-<PROJECT_ID>"` when filed in a Project)
    - `conversation_template_id`: `string | null`
    - `is_archived`: `boolean`
    - `create_time`, `update_time`: ISO-8601 strings

---

## 3. List Projects & Project Chats

- **Projects Sidebar Endpoint:**
  - `GET https://chatgpt.com/backend-api/gizmos/snorlax/sidebar?conversations_per_gizmo=5&limit=20&owned_only=false&include_local_thread_placeholders=true` (`200 OK`, cursor-paginated via `cursor` query param).
- **Distinguishing Projects from Custom GPTs:**
  - Projects live under the `snorlax` namespace, use `gizmo_type: "snorlax"`, and have IDs prefixed **`g-p-<PROJECT_ID>`** (URLs `/g/g-p-<PROJECT_ID>-<slug>/project`), whereas Custom GPTs use `g-<ID>` without `g-p-`.
- **Projects JSON Paths (`snorlax/sidebar`):**
  - Project ID: `items[].gizmo.gizmo.id` (`"g-p-<PROJECT_ID>"`)
  - Project Name: `items[].gizmo.gizmo.display.name` (`string`)
  - Pagination cursor: Root `cursor` (`string | null`)
- **Per-Project Conversations Endpoint (triggered when opening a Project):**
  - `GET https://chatgpt.com/backend-api/gizmos/g-p-<PROJECT_ID>/conversations?limit=50&owned_only=false&include_local_thread_placeholders=true` (`200 OK`, cursor-paginated via `cursor`).
  - Response: `{ items: Conversation[], cursor: string | null }`.

---

## 4. Create Blank Project (`[TEST-EXT] A`, `[TEST-EXT] B`)

- **Method & URL:** `POST https://chatgpt.com/backend-api/projects`
- **Status:** `200 OK` (no Sentinel/PoW headers)
- **Response JSON Path for `<PROJECT_ID>`:** `resource.gizmo.id` (`"g-p-<PROJECT_ID>"`), alongside `resource.gizmo.display.name`, `resource.gizmo.instructions` (`""`), `resource.gizmo.gizmo_type` (`"snorlax"`), `resource.gizmo.is_archived` (`false`), `resource.gizmo.created_at`, `resource.gizmo.updated_at`.

---

## 5. Rename Project (`[TEST-EXT] A` → `[TEST-EXT] A Renamed`)

- **Method & URL:** `PATCH https://chatgpt.com/backend-api/projects/g-p-<PROJECT_ID>`
- **Status:** `200 OK` (no Sentinel/PoW headers)
- **Response:** `{ resource: { gizmo: { ..., display: { name: "[TEST-EXT] A Renamed", ... } } } }`.

---

## 6. Move / Reassign / Remove Chat (`moveIsOneWay: false`)

All three operations use the same endpoint with **no confirmation modal**:
- **Method & URL:** `PATCH https://chatgpt.com/backend-api/conversation/<CHAT_ID>`
- **Status & Response:** `200 OK`, `{"success": true}` (no Sentinel/PoW headers)
- **Verified UI Flows:**
  1. Standalone → `[TEST-EXT] A Renamed`: `Chat actions` → `Move to project` → `[TEST-EXT] A Renamed`.
  2. Direct reassignment `[TEST-EXT] A Renamed` → `[TEST-EXT] B`: `Chat actions` → `Move to project` → `[TEST-EXT] B`.
  3. Remove `[TEST-EXT] B` → Standalone: `Chat actions` → `Remove from project` (clears `gizmo_id`; URL reverts to `/c/<CHAT_ID>`).
- **Verdict:** **`moveIsOneWay: false`**.

---

## 7. Delete Project & Chat Survival (`deleteDeletesChats: true`)

- **Method & URL:** `DELETE https://chatgpt.com/backend-api/gizmos/g-p-<PROJECT_ID>`
- **Status & Response:** `200 OK`, `{"deleted": true}` (no Sentinel/PoW headers)
- **Exact Verbatim Confirmation Modal Text:**
  - **Heading:** `Delete this project?`
  - **Body:**
    > `This will permanently delete this project and all of its chats. This cannot be undone.`
    > `Files saved to your Library will not be deleted.`
    > `To save chats, move them out of your project or to another project before deleting.`
  - **Buttons:** `Cancel`, `Delete permanently`
- **Verdict:** **`deleteDeletesChats: true`** — confirmed `"Ping test"` was permanently deleted along with `[TEST-EXT] A Renamed` and disappeared from both the sidebar and `GET /backend-api/conversations`.

---

## 8. Sidebar DOM (`observeChanges()`) & SPA Routing

- **Important Note:** **Zero** `data-testid` attributes exist inside `nav[aria-label="Chat history"]`.
- **Stable Non-Hashed Selectors:**
  - Sidebar root: `aside` / `[role="complementary"]` → `nav[aria-label="Chat history"]`
  - Section headers: `nav[aria-label="Chat history"] h2 button` (`"Projects"`, `"Recents"`)
  - Project rows: `nav[aria-label="Chat history"] [role="listitem"]` containing `[role="group"][aria-label="<Project Name>"] > button` (Projects are `<button>` elements, not `<a>`), with sibling `button[aria-label^="Project actions for "]` and `button[aria-label^="New chat in "]`
  - Expanded Project inline chats: `[role="list"][aria-label^="Chats in "]` containing `a[href*="/g/g-p-"]` (`/g/g-p-<PROJECT_ID>/c/<CHAT_ID>`)
  - Standalone & Recents chat links: `nav[aria-label="Chat history"] a[href^="/c/"]` and `a[href*="/g/g-p-"]`
- **SPA Transitions:** Navigating between standalone chats (`/c/<CHAT_ID>`), Projects (`/g/g-p-<PROJECT_ID>-<slug>/project`), and Project chats (`/g/g-p-<PROJECT_ID>/c/<CHAT_ID>`) is a **client-side SPA transition** (`history.pushState`).

---

## 9. Unverified Wire Bodies (Confirm in DevTools Before Coding `ChatGPTAdapter`)

Because `webview_browser`'s network monitor omits outbound `POST`/`PATCH` request bodies:
1. **`POST /backend-api/projects` request JSON keys** (e.g. `{ name }` vs `{ display: { name }, instructions: "" }`).
2. **`PATCH /backend-api/projects/g-p-<PROJECT_ID>` request JSON keys** (partial `{ name }` vs full gizmo object).
3. **`PATCH /backend-api/conversation/<CHAT_ID>` request JSON keys** for move/reassign (`{ gizmo_id: "g-p-<PROJECT_ID>" }`) vs remove (`{ gizmo_id: null }`).

---

## Wire-Body Confirmation (2026-12-18)

Captured by hooking `fetch` on `https://chatgpt.com` and recording only methods, URLs and request JSON bodies (no headers or tokens). Only `[TEST-EXT] Probe` (renamed `[TEST-EXT] Probe Renamed`) and one `[TEST-EXT] ping` chat were used. A read-only check afterwards found zero `[TEST-EXT]` Projects and chats. Resolves all three items in Section 9.

1. **Create blank Project:** `POST /backend-api/projects`, body
   `{"emoji":null,"instructions":"","memory_scope":"unset","name":"[TEST-EXT] Probe","theme":null}`.
   Response top-level keys: `resource`, `error`, `sharing_targets`. New ID at `resource.gizmo.id` (`g-p-<PROJECT_ID>`).
2. **Rename Project:** `PATCH /backend-api/projects/g-p-<PROJECT_ID>`, body
   `{"emoji":null,"instructions":"","name":"[TEST-EXT] Probe Renamed","theme":null}`.
   This is a **full-object payload, not name-only**. A name-only `{"name": ...}` PATCH was tested on the throwaway Project and rejected with **HTTP 422** (`{detail}`). The rename body therefore resends `emoji`, `instructions` and `theme`. Sending `instructions: ""` for a real Project **would wipe its custom instructions**, so the adapter must resend the current values. They are available from the sidebar list: `items[].gizmo.gizmo.instructions` (string), `items[].gizmo.gizmo.display.emoji` and `.display.theme` (nullable). `memory_scope` is create-only.
3. **Move chat into a Project:** `PATCH /backend-api/conversation/<CHAT_ID>`, body `{"gizmo_id":"g-p-<PROJECT_ID>"}`. Response `{"success":true}`. No other keys.
   **Remove back to standalone:** same endpoint, body **`{"gizmo_id":""}`** (an empty string, **not `null`**). Response `{"success":true}`.
   **Reassign A → B:** not exercised, because only one throwaway Project was permitted. By the Section 6 verification (same endpoint, no modal) it is the move body with the target ID, `{"gizmo_id":"g-p-<TARGET_ID>"}`.

Also observed:
- Chat delete: modal "Delete chat?" → `DELETE /backend-api/conversation/id/<CHAT_ID>?delete_generated_artifacts=true&...` (query string truncated by the hook). A `PATCH {is_visible:false}`-style soft delete was not seen.
- Project delete: `DELETE /backend-api/gizmos/g-p-<PROJECT_ID>` (200), after the confirm button `Delete permanently`.
- Sidebar list response root keys: `items`, `cursor`. Each item has `gizmo` (with nested `gizmo`, `tools`, `files`, `product_features`, ...) and `conversations`. The nested `gizmo.gizmo.gizmo_type` identifies the Project.
- Menu labels: the chat menu offers `Move to project` (also `Remove from project` once filed). The project row menu offers `Rename project`, `Delete project`.
