# Claude (`https://claude.ai`) — Regular Chat Projects Specification

> **Source:** Reconciled from `docs/claude-chat-projects-capture.md` (2026-12-17).
> **Scope:** Regular Claude Chat Projects (`/api/organizations/<ORG_ID>/projects*`, `/project/<PROJECT_ID>`, `/chats`). Cowork cloud-workflow channels (`/cowork/projects`, `/code/project/*`, `/v1/code/*`) are a separate workflow system and **out of scope** (archived in the Appendix below for reference only).
> **Platform Safety Invariants (`AGENTS.md`):**
> - `moveIsOneWay: false` — **VERIFIED.** `POST .../chat_conversations/move_many` supports moving into a Project, direct reassignment Project A → Project B, and removing back to Uncategorized (`project_uuid: null`).
> - `deleteDeletesChats: true` — **VERIFIED.** `DELETE .../projects/<PROJECT_ID>` permanently deletes all contained chats (confirmed via `deleted_conversation_uuids`). Always offer safe-delete evacuation (moving chats to Uncategorized first, noting Project files and custom instructions will still be deleted) or double-confirmed permanent delete.
> - **Archived Project Deletion:** Archiving does **not** block deletion; archived projects delete directly via `DELETE .../projects/<PROJECT_ID>` without unarchiving first.

---

## 1. Auth, Headers & Org ID

- **No `"world": "MAIN"` bridge needed** and **no `/v1/code/*` beta headers needed.**
- **Cookies:** Same-origin `credentials: "include"`.
- **Headers:** `content-type: application/json` for JSON requests (`POST`, `PUT`, `DELETE`). `<ORG_ID>` is in the URL path (`x-organization-uuid` is NOT sent).
- **Org ID Resolution:**
  1. Primary: Read `lastActiveOrg` from `document.cookie` (exact cookie name match + `decodeURIComponent`; verified non-`HttpOnly`).
  2. Fallback: `GET /api/organizations` → pick the org where `Array.isArray(org.capabilities) && org.capabilities.includes("chat")` and read `org.uuid`.

---

## 2. Verified Regular Chat Projects Endpoints

### A. List Projects (Offset-Paginated)
- **Method & URL:** `GET /api/organizations/<ORG_ID>/projects_v2?limit=30&offset=0&filter=is_creator&order_by=latest_activity&is_archived=false&include_has_archived=true` (HTTP `200`)
- **Pagination:** Increment `offset` by `limit` while `pagination.has_more === true` (guarded by `seenOffsets` + `maxPages`).
- **Response:** `{ data: Project[], pagination: { total, limit, offset, has_more }, has_archived: boolean }`
- **Item Fields (`data[]`):**
  - `uuid`: Project ID (`https://claude.ai/project/<uuid>`)
  - `name`: Project name
  - `description`: Project description
  - `archived_at`: ISO-8601 string or `null`
  - `is_private`, `is_starred`: booleans

### B. Create Blank Chat Project
- **Method & URL:** `POST /api/organizations/<ORG_ID>/projects` (HTTP `201`)
- **Payload (blank instructions, blank description, zero files, unstarred organizational folder):**
  ```json
  {
    "is_starred": false,
    "name": "<PROJECT_NAME>",
    "description": "",
    "is_private": true
  }
  ```
- **Response:** Top-level `response.uuid` (`string`).

### C. Rename Chat Project
- **Method & URL:** `PUT /api/organizations/<ORG_ID>/projects/<PROJECT_ID>` (HTTP `202`)
- **Payload (partial update — full object NOT required):**
  ```json
  { "name": "<NEW_NAME>" }
  ```

### D. List Chats (Standalone + Filed)
- **Method & URL:** `GET /api/organizations/<ORG_ID>/chat_conversations_v2?limit=30&offset=0&archived=false&light_settings=true&short_summaries=true` (HTTP `200`)
- **Pagination:** Increment `offset` by `limit` while `has_more === true`.
- **Response:** `{ data: Chat[], has_more: boolean, next_cursor: string }`
- **Item Fields (`data[]`):**
  - `uuid`: Chat ID (`https://claude.ai/chat/<uuid>`)
  - `name`: Chat title
  - `project_uuid`: `"<PROJECT_ID>"` (present on filed chats; omitted on standalone chats)
  - `project`: `{ uuid: "<PROJECT_ID>", name: "<PROJECT_NAME>" }` or `null`
  - `updated_at`, `created_at`
- **No per-project fan-out required:** Filed chats appear directly in `chat_conversations_v2` with `project_uuid ?? project?.uuid ?? null`.

### E. Move / Reassign / Remove Chats (Batch-Capable)
- **Method & URL:** `POST /api/organizations/<ORG_ID>/chat_conversations/move_many` (HTTP `200`)
- **Payload (Assign or Direct Reassign `A → B`):**
  ```json
  {
    "conversation_uuids": ["<CHAT_ID>"],
    "project_uuid": "<PROJECT_ID>"
  }
  ```
- **Payload (Remove back to Uncategorized):**
  ```json
  {
    "conversation_uuids": ["<CHAT_ID>"],
    "project_uuid": null
  }
  ```
- **Response:** `{ "failed": string[], "failed_reasons": Record<string, string>, "moved": string[] }`
  - Always inspect `failed` / `failed_reasons` even on HTTP `200` and throw if any requested UUID failed.

### F. Delete Chat Project
- **Method & URL:** `DELETE /api/organizations/<ORG_ID>/projects/<PROJECT_ID>` (HTTP `200`)
- **Verbatim Warning Text:** `“<Project Name>” and all of its sessions will be permanently deleted. This can’t be undone.`
- **Response:** `{ "deleted_conversation_uuids": string[], "deleted_conversation_uuids_complete": boolean }`

---

## 3. Stable Sidebar DOM Selectors (`observeChanges()`)

- Sidebar container: `complementary[aria-label="Sidebar"]`, `nav[aria-label="Navigation"]`, `[data-testid="sidebar"]`
- Recents & Projects sections: `[data-testid="sidebar-recents"]`, `[data-testid="sidebar-projects"]`
- Classic Chat Project links: `a[href^="/project/"]`
- Chat links: `a[href^="/chat/"]` *(exclude `a[href^="/scheduled-task/"]`)*
- Expand project sessions button: `button[aria-label^="Toggle sessions for "]`
- Row menu button: `button[aria-label^="More options for "]`

---

## Appendix: Cowork Channels (Unused / Out of Scope)

Earlier discovery (`docs/claude-capture.md`) captured Cowork's cloud-workflow Projects ("Project coordinator · Beta") under `/cowork/projects`, `/code/project/chan_<ID>`, and `/v1/code/channels`. Those channels use `chan_<ID>` IDs, require `/v1/code/*` beta headers (`anthropic-version: 2023-06-01`, `anthropic-beta: ccr-byoc-2025-07-29`, `anthropic-client-feature: ccr`, `x-organization-uuid`), and use one-way copy-import (`threads:import`) that archives original chats for 14-day deletion. They are intentionally **not used** by `ClaudeAdapter`, and `core/bootstrap.js` avoids mounting on `/cowork/*` and `/code/project/*` routes.
