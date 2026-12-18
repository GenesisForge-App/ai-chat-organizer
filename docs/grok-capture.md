# Grok (`https://grok.com`) — API & DOM Discovery Specification

> **Discovery Status:** Complete (`[TEST-EXT]` end-to-end API & DOM pass; all `[TEST-EXT]` Projects and chats deleted and verified clean).
> **Privacy:** All cookies, tokens, `x-statsig-id` values, real user/workspace/project/chat IDs (`<WORKSPACE_ID>`, `<PROJECT_ID>`, `<CHAT_ID>`), and personal titles/messages are redacted.

> **Capture Note:** The browser network monitor captures URLs, HTTP methods, request header names & static values, status codes, and response previews (up to 2048 chars), but does not expose `POST`/`PUT` request `postData` bodies. The exact `POST`/`PUT` JSON body keys flagged in **Section 9 (Unverified Wire Details)** should be confirmed in Chrome DevTools Network before finalizing `adapters/grokAdapter.js`.

---

## 1. Headers & Anti-Bot Check

- **Authentication:** Same-origin cookie-based session auth (`credentials: "include"`). No `Authorization` header is sent on `/rest/*` calls.
- **Anti-Bot & Tracing Headers on `https://grok.com/rest/*`:**
  - `x-statsig-id`: **Not observed** on any `/rest/*` or `/api/*` endpoint.
  - `traceparent`: **Not observed**.
  - `baggage`: **Present** on all `/rest/*` and `/api/*` requests (Sentry dynamic sampling context).
  - `sentry-trace`: **Present** on all `/rest/*` and `/api/*` requests.
  - `x-xai-request-id`: **Present** on core `/rest/workspaces`, `/rest/workspaces/*`, `/rest/app-chat/*`, `/rest/user-settings`, etc. (client-generated UUID per request).
  - **Workspace/Org header:** **None** (`workspaceId` is passed in the URL path or query string).
- **Static / Standard Headers:** `accept: */*`, `content-type: application/json` (on `POST`/`PUT`), `origin: https://grok.com/`, `sec-fetch-site: same-origin`, `sec-fetch-mode: cors`.
- **Bridge Verdict:** Plain same-origin `fetch(..., { credentials: "include" })` + `content-type: application/json` + `x-xai-request-id: crypto.randomUUID()` from an isolated content script should suffice — **no `"world": "MAIN"` bridge is expected to be needed**.

---

## 2. List Chats

- **Primary Endpoint (includes both standalone and Project-filed chats):**
  - `GET https://grok.com/rest/app-chat/conversations?pageSize=60` (HTTP `200`)
  - **Pagination (Page 2+):** `GET https://grok.com/rest/app-chat/conversations?pageSize=60&pageToken=<PAGE_TOKEN>`
  - **Search:** `GET https://grok.com/rest/app-chat/conversations?pageSize=60&searchQuery=<URL_ENCODED_QUERY>`
- **Sidebar / Filtered Variants:**
  - Standalone only: `GET /rest/app-chat/conversations?pageSize=<N>&excludeProjects=true`
  - Starred only: `GET /rest/app-chat/conversations?pageSize=60&filterIsStarred=true&excludeProjects=true`
  - Per-Project preview: `GET /rest/app-chat/conversations?pageSize=4&workspaceId=<PROJECT_ID>`
  - Single chat detail: `GET /rest/app-chat/conversations_v2/<CHAT_ID>?includeWorkspaces=true&includeTaskResult=true`
- **Filed Chats Behavior:**
  - Without `excludeProjects=true` (main `/history` call), filed chats **appear directly in the main list** with `"workspaceId": "<PROJECT_ID>"` (standalone chats omit `workspaceId`) — **no per-Project fan-out required**.
- **`From X` Distinguishing Field:**
  - Conversation objects include `"creationSource"` (e.g. `"CONVERSATION_CREATION_SOURCE_STANDALONE"` for normal web chats). No `From X` chat was present in the sample to verify its exact enum value.
- **Conversation JSON Key/Type Structure (`conversations[]`):**
  - `conversationId`: `string` (UUID → URL `https://grok.com/c/<CHAT_ID>`)
  - `title`: `string`
  - `workspaceId`: `string` (present when filed in a Project; omitted on standalone chats)
  - `workspaces`: `Array<object>` (observed as `[]` even when `workspaceId` was set)
  - `createTime`, `modifyTime`: `string` (ISO-8601)
  - `kind`: `string` (e.g. `"CONVERSATION_KIND_MAIN"`, `"CONVERSATION_KIND_IMAGINE"`)
  - `creationSource`: `string`
  - `starred`, `temporary`, `hasUnreadCheckin`: `boolean`
  - `systemPromptName`: `string`, `mediaTypes`: `string[]`, `latestAssetMetadata`: `object | null`, `taskResult`: `object | null`

---

## 3. List Projects (Workspaces)

- **Primary Endpoint:**
  - `GET https://grok.com/rest/workspaces?pageSize=50&orderBy=ORDER_BY_LAST_USE_TIME&kind=WORKSPACE_KIND_ALL` (HTTP `200`)
- **Shared Workspaces:** `GET https://grok.com/rest/workspaces/shared?pageSize=50&orderBy=ORDER_BY_LAST_USE_TIME`
- **Personal vs. Team Endpoints (Do Not Confuse):**
  - Team/Business endpoints are separate: `POST /rest/grok-business/personal-team-conversion` and `GET /rest/grok-business/manageable-admin-teams`.
- **Workspace JSON Key/Type Structure (`workspaces[]`):**
  - `workspaceId`: `string` (UUID → URL `https://grok.com/project/<PROJECT_ID>`)
  - `name`: `string`
  - `createTime`, `lastUseTime`: `string` (ISO-8601)
  - `isPublic`: `boolean`
  - `accessLevel`: `string` (e.g. `"ACCESS_LEVEL_ADMIN"`)
  - `conversationStarters`: `string[]`
  - `viewCount`: `string`

---

## 4. Create Blank Project (`[TEST-EXT] A`, `[TEST-EXT] B`)

- **Method & URL:** `POST https://grok.com/rest/workspaces`
- **Status:** `200 OK`
- **Headers:** `content-type: application/json`, `x-xai-request-id`, `baggage`, `sentry-trace`, `credentials: "include"`.
- **Response:** Created workspace object at top-level → **`response.workspaceId`** (`<PROJECT_ID>`).
- **Invariant (`AGENTS.md`):** Always create organizational Projects with blank custom instructions and zero attached files.

---

## 5. Rename Project (`[TEST-EXT] A` → `[TEST-EXT] A Renamed`)

- **Method & URL:** `PUT https://grok.com/rest/workspaces/<PROJECT_ID>`
- **Status:** `200 OK`
- **Headers:** `content-type: application/json`, `x-xai-request-id`, `baggage`, `sentry-trace`, `credentials: "include"`.
- **Payload Note:** Exact `PUT` body (partial `{ name }` vs. full workspace object) must be verified in DevTools Network before coding `GrokAdapter`.

---

## 6. Add / Reassign / Remove Chat (`moveIsOneWay: false`)

- **Chat Menu Labels:**
  - Standalone: `Add to Project` (executes immediately, **no confirmation modal**).
  - Inside a Project: `Move to Project` (direct reassignment, **no confirmation modal**) and `Remove from Project`.
- **Add / Direct Reassign (`A` → `B`):**
  - `POST https://grok.com/rest/workspaces/<TARGET_PROJECT_ID>/conversations`
  - **Status & Response:** `200 OK`, `{}`.
  - Directly reassigns without needing an intermediate remove.
- **Remove Back to Standalone:**
  - **Verbatim Modal:** `"Remove this chat from <Project Name>?"` (`Remove from Project` | `Cancel`)
  - `DELETE https://grok.com/rest/workspaces/<PROJECT_ID>/conversations/<CHAT_ID>`
  - **Status & Response:** `200 OK`, `{}`.
- **Verdict:** **`moveIsOneWay: false`**.

---

## 7. Delete Project & Chat Survival (`deleteDeletesChats: false` + Grok Quirk)

- **Verbatim Delete Project Modal:**
  - **Heading:** `Are you sure?`
  - **Body:** `The project's chats stay as standalone chats. This can't be undone.`
  - **Buttons:** `Delete project` | `Cancel`
- **Method & URL:** `DELETE https://grok.com/rest/workspaces/<PROJECT_ID>`
- **Status & Response:** `200 OK`, `{}`.
- **Verdict (`deleteDeletesChats: false`) & Critical Grok Quirk:**
  - The conversation **survived** on `https://grok.com/history` and `GET /rest/app-chat/conversations_v2/<CHAT_ID>` still returned `200 OK`.
  - **IMPORTANT GROK BUG OBSERVED:** Deleting a non-empty Project did **NOT** clear `workspaceId` on the surviving conversation. Clicking that chat on `/history` redirected to `/project/<DELETED_PROJECT_ID>?tab=conversations&chat=<CHAT_ID>`, which failed with `"This project isn't available"` (HTTP `404`).
  - **Adapter Recommendation:** Even though `deleteDeletesChats` is `false`, `GrokAdapter` should **evacuate chats first** (`DELETE /rest/workspaces/<PROJECT_ID>/conversations/<CHAT_ID>`) before calling `DELETE /rest/workspaces/<PROJECT_ID>` so users never end up with broken/orphaned chats!
- *(Reference only — unwired soft-delete chat endpoint observed during cleanup: `DELETE /rest/app-chat/conversations/soft/<CHAT_ID>` → `200 OK`, `{}`.)*

---

## 8. Sidebar DOM (`observeChanges()`) & SPA Transitions

- **Sidebar Container:** `aside` / `[aria-label="App navigation"]` (`role="complementary"`).
- **Important Selector Characteristics:**
  - **Zero `<a>` (`href`) links** and **zero `data-testid` attributes** exist inside `[aria-label="App navigation"]` (`a[href^="/c/"]` links exist on `/history`, not in the sidebar).
  - Sidebar items are `<button>` elements with stable `aria-label` / `aria-expanded` / accessible names:
    - Collapsible sections: `button[aria-expanded]` (`"Bots"`, `"Projects"`, `"Chats"`)
    - Project controls: `button[aria-label="Projects options"]`, `button[aria-label="New project"]`
    - Chat controls: `button[aria-label="Chats options"]`
    - Row hover actions: `button[aria-label^="Actions for "]`
- **SPA Transitions:** Navigating between `/`, `/c/<CHAT_ID>`, `/project/<PROJECT_ID>`, and `/history` is a **client-side SPA transition** (Next.js App Router, zero document reloads).

---

## 9. Unverified Wire Details (Confirm in DevTools Before Coding `GrokAdapter`)

Because `webview_browser`'s network monitor omits `POST`/`PUT` `postData` and caps response previews at 2048 chars:
1. **`POST /rest/workspaces` request body keys** (e.g. `{ name, customInstructions: "" }` vs other defaults).
2. **`PUT /rest/workspaces/<PROJECT_ID>` request body** (partial `{ name }` vs. full workspace object).
3. **`POST /rest/workspaces/<PROJECT_ID>/conversations` request body** (e.g. `{ conversationId }` vs `{ conversationIds: [...] }`).
4. **Top-level pagination token key** in `GET /rest/app-chat/conversations` and `GET /rest/workspaces` responses (e.g. `nextPageToken`).

---

## Wire-Body Confirmation (2026-12-17)

Captured by hooking `fetch` on `https://grok.com` and recording request bodies plus top-level response key names only. Only `[TEST-EXT] Probe` (renamed to `[TEST-EXT] Probe Renamed`) and one `[TEST-EXT] ping` chat were used. Both were removed afterwards. A read-only check found zero `[TEST-EXT]` Projects and chats. Resolves all four items in Section 9.

1. **Create blank Project:** `POST /rest/workspaces`, body `{"name":"[TEST-EXT] Probe","kind":"WORKSPACE_KIND_UNIFIED"}`. No instructions or file keys were sent when the description and files were left blank. Response top-level keys: `workspaceId`, `name`, `createTime`, `lastUseTime`, `isPublic`, `accessLevel`, `conversationStarters`, `viewCount`, `conversationsCreatedCount`, `cloneCount`, `kind`, `shareDecisionTime`.
2. **Rename Project:** `PUT /rest/workspaces/<PROJECT_ID>`, body `{"name":"[TEST-EXT] Probe Renamed"}`. This is a **partial, name-only PUT**. The response is the full workspace object (same keys as create). No cached metadata is needed to rename.
3. **Add chat to Project:** `POST /rest/workspaces/<PROJECT_ID>/conversations`, body `{"conversationId":"<CHAT_ID>"}`. This takes a **single ID**, not an array. Response `{}` (200).
4. **Pagination:** the response key is **`nextPageToken`** (string) on both `GET /rest/app-chat/conversations?pageSize=60` (also carries `conversations[]`, `textSearchMatches[]`) and `GET /rest/workspaces?...` (carries `workspaces[]`). The request parameter is **`pageToken=<nextPageToken>`**, verified on both endpoints: page 2 returned different items and its own `nextPageToken`. The key is omitted on the last page.

Also confirmed:
- `DELETE /rest/workspaces/<PROJECT_ID>/conversations/<CHAT_ID>` (no body) returns 200. The menu label for a filed chat is `Remove from Project`.
- Chat delete: `DELETE /rest/app-chat/conversations/<CHAT_ID>` (no body), modal "Delete conversation? This conversation will be permanently deleted."
- The header menu button on a chat page is `button[aria-label="Conversation Actions"]`.
- New-project dialog fields: `Project name`, `What's this project about?`.
- The chat's title is auto-generated, not the typed text.
