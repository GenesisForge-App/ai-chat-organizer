# Regular Claude Chat Projects Capture (`https://claude.ai/projects`)

> **Scope:** Strictly regular Claude Chat Projects (`/api/organizations/<ORG_ID>/projects*`, `/project/<PROJECT_ID>`, `/chats`, and regular chat sidebar/menus). Cowork Beta Channels (`/cowork/projects`, `/code/project/chan_*`, `/v1/code/*`) were excluded.
> **Privacy:** All real org/user/chat/project UUIDs, cookies, tokens, and personal titles/messages are redacted (`<ORG_ID>`, `<PROJECT_ID>`, `<CHAT_ID>`, `<USER_ID>`, `<USER_NAME>`).
> **Cleanup:** Verified clean across active chats, archived chats, active projects, and archived projects — zero `[TEST-EXT]` items remain.

---

## Executive Summary & Verified Capabilities

| Capability | Value | Verified Behavior |
|---|---|---|
| `moveIsOneWay` | **`false`** | `POST .../chat_conversations/move_many` supports moving into a project, directly reassigning Project A → Project B, and removing back to standalone (`"project_uuid": null`). |
| `deleteDeletesChats` | **`true`** | `DELETE .../projects/<PROJECT_ID>` permanently deletes contained chats (confirmed via `deleted_conversation_uuids` in response and absence from active/archived chats). |
| `archivedRequiresUnarchiveBeforeDelete` | **`false`** | Archived Chat Projects expose `Delete` directly on `/projects?category=mine&archived=true` and delete with HTTP `200` without unarchiving first. |
| Filed chats in main chat list | **`true`** | `chat_conversations_v2` returns filed chats directly with `project_uuid` and `project: { uuid, name }` — no per-project fan-out required. |
| Rename payload | **Partial `PUT`** | `PUT .../projects/<PROJECT_ID>` accepts `{"name": "..."}` only (HTTP `202`). |

---

## Request Headers (`/api/organizations/<ORG_ID>/*`)

- `credentials: "include"` (same-origin session cookies; org ID is in the URL path).
- Static non-secret headers observed:
  - `content-type`: `application/json` (on `projects_v2`, `POST/PUT/DELETE projects`, `POST chat_conversations/move_many`; omitted on `GET chat_conversations_v2`)
  - `anthropic-client-platform`: `web_claude_ai`
  - `anthropic-client-version`: `1.0.0`
  - `anthropic-client-capabilities`: `mfa_sms_v1, mfa_email_v1, plugin_reach_v2, saved_notice_line_v1, greeting_timed_line_v1, tawny_sandpiper_v1, visualize_as_mcp_app_v1, copper_inlet_v1`
- **Not sent** on `/api/organizations/<ORG_ID>/*`: `anthropic-version`, `anthropic-beta`, `anthropic-client-feature`, `x-organization-uuid`.

---

## 1. List Projects

1. **Main Projects list (active & archived tabs on `/projects`):**
   - `GET https://claude.ai/api/organizations/<ORG_ID>/projects_v2?limit=30&offset=0&filter=is_creator&order_by=latest_activity&is_archived=false&include_has_archived=true` (HTTP `200`)
   - Archived tab (`/projects?category=mine&archived=true`) sends `is_archived=true`.
   - **Pagination:** Offset-based (`limit`, `offset`); response includes `pagination: { total, limit, offset, has_more }` and `has_archived: boolean`.
   - **Response shape:** `{ "data": Project[], "pagination": { "total": number, "limit": number, "offset": number, "has_more": boolean }, "has_archived": boolean }`
2. **Additional `projects_v2` query observed on `/projects`:**
   - `GET https://claude.ai/api/organizations/<ORG_ID>/projects_v2?limit=10&offset=0&creator_filter=is_creator&is_archived=false` (HTTP `200`)
3. **Sidebar / Starred & Own Projects list (fires globally on `/chats`, `/projects`):**
   - `GET https://claude.ai/api/organizations/<ORG_ID>/projects?include_harmony_projects=true&limit=200&starred=true&with_own_projects=true` (HTTP `200`)
   - **Response shape:** Top-level JSON array `Project[]` (no `pagination` wrapper).

### `Project` JSON Field Paths (`projects_v2.data[i]` / `projects[i]`)
- `uuid`: `string` (Project ID; routes to `/project/<PROJECT_ID>`)
- `name`: `string`
- `description`: `string`
- `archived_at`: `string | null` (ISO-8601 when archived, `null` when active) and `archiver: { uuid, full_name } | null` *(Note: `is_archived` is a query param / `PUT` body field, not a response field)*
- `is_private`: `boolean`
- `is_starred`: `boolean`
- `prompt_template`: omitted from `projects_v2` list items; present at top-level `prompt_template` (`string`) on `GET /api/organizations/<ORG_ID>/projects/<PROJECT_ID>?include_has_sync_sources=true&include_counts=false` and `POST`/`PUT` responses.
- `docs_count`, `files_count`: `null` in `projects_v2` list items and when `include_counts=false`; `0` in `POST`/`PUT` responses.
- Per-project chat count: `GET /api/organizations/<ORG_ID>/projects/<PROJECT_ID>/conversations_v2?limit=30&offset=0` → `pagination.total`.
- Other fields: `creator: { uuid, full_name }`, `is_starter_project`, `is_harmony_project`, `type`, `subtype`, `settings`, `permissions`, `created_at`, `updated_at`, `moved_to`.

---

## 2. Create Blank Chat Project

- **UI note on `/projects`:** The `"New project"` modal defaults `"Project coordinator"` (`Beta`) to ON (which would hit `/v1/code/channels`). Toggling it OFF creates a regular Chat Project via REST below.
- **Method & URL:** `POST https://claude.ai/api/organizations/<ORG_ID>/projects`
- **HTTP Status:** `201`
- **Minimal Request Payload (blank instructions & zero files):**
  ```json
  {
    "is_starred": true,
    "name": "[TEST-EXT] A",
    "description": "",
    "is_private": true
  }
  ```
- **Response Path to New Project ID:** Top-level `response.uuid`.

---

## 3. Rename Project

- **Method & URL:** `PUT https://claude.ai/api/organizations/<ORG_ID>/projects/<PROJECT_ID>`
- **HTTP Status:** `202`
- **Request Payload (partial update supported — full object NOT required):**
  ```json
  {
    "name": "[TEST-EXT] A Renamed"
  }
  ```

---

## 4. List Chats (Including Filed Chats)

- **Main Chat List Endpoint:**
  - `GET https://claude.ai/api/organizations/<ORG_ID>/chat_conversations_v2?limit=30&offset=0&archived=false&light_settings=true&short_summaries=true&umber_sparrow_rows=true&consistency=eventual` (HTTP `200`)
  - **Filed chats appear directly in `data[]`** with:
    - `project_uuid`: `"<PROJECT_ID>"` (omitted on standalone chats)
    - `project`: `{ "uuid": "<PROJECT_ID>", "name": "<PROJECT_NAME>" }` (`null` on standalone chats)
- **Per-Project Fetch Endpoints (observed when opening `/project/<PROJECT_ID>`):**
  1. `GET https://claude.ai/api/organizations/<ORG_ID>/projects/<PROJECT_ID>?include_has_sync_sources=true&include_counts=false` (HTTP `200`)
  2. `GET https://claude.ai/api/organizations/<ORG_ID>/projects/<PROJECT_ID>/conversations_v2?limit=30&offset=0` (HTTP `200`; `{ "data": Conversation[], "pagination": { "total", "limit", "offset", "has_more" } }`)

---

## 5. Move / Reassign / Remove Chat (`moveIsOneWay: false`)

- **UI Behavior:**
  - Standalone chat menu label: **`Move to project`** (Classic Chat Projects appear as `role="menuitemradio"`, Beta Channels as `role="menuitem"`). **No warning modal** is shown; moves immediately with toast `"Moved to <Project Name>"`.
  - Once inside a Classic Chat Project, the chat menu changes to **`Change project`** and **`Remove from project`**.
- **Unified Move / Reassign / Remove Endpoint:**
  - **Method & URL:** `POST https://claude.ai/api/organizations/<ORG_ID>/chat_conversations/move_many`
  - **HTTP Status:** `200`
  - **Assign or Direct Reassign (`A` → `B`):**
    ```json
    {
      "conversation_uuids": ["<CHAT_ID>"],
      "project_uuid": "<PROJECT_ID>"
    }
    ```
  - **Remove Back to Standalone (Uncategorized):**
    ```json
    {
      "conversation_uuids": ["<CHAT_ID>"],
      "project_uuid": null
    }
    ```
  - **Response Body:**
    ```json
    {
      "failed": [],
      "failed_reasons": {},
      "moved": ["<CHAT_ID>"]
    }
    ```

---

## 6. Archive & Delete Project (`deleteDeletesChats: true`)

- **Archive Project:**
  - `PUT https://claude.ai/api/organizations/<ORG_ID>/projects/<PROJECT_ID>` (HTTP `202`)
  - Payload: `{"is_archived": true, "is_starred": false}`
- **Archived Project Deletion:**
  - Archived projects on `/projects?category=mine&archived=true` expose **`Delete`** directly alongside **`Unarchive`** (no unarchive-first requirement).
- **Delete Project:**
  - **Method & URL:** `DELETE https://claude.ai/api/organizations/<ORG_ID>/projects/<PROJECT_ID>`
  - **HTTP Status:** `200`
  - **Verbatim Delete Modal Warning Text (`alertdialog "Delete project"`):**
    > `“<Project Name>” and all of its sessions will be permanently deleted. This can’t be undone.`
  - **Response Body:**
    ```json
    {
      "deleted_conversation_uuids": ["<CHAT_ID>"],
      "deleted_conversation_uuids_complete": true
    }
    ```
  - **Confirmed:** Contained chats are permanently deleted (`deleteDeletesChats: true`).

---

## 7. Stable DOM Selectors (`observeChanges`)

- **Left Sidebar:** `complementary[aria-label="Sidebar"]` → `nav[aria-label="Navigation"]`
- **Pinned Projects & Expanded Sessions:**
  - Classic Chat Project links: `a[href^="/project/"]` *(distinguished from Cowork Beta Channels `a[href^="/code/project/chan_"]`)*
  - Expand sub-chats button: `button[aria-label^="Toggle sessions for "]`
  - Row menu button: `button[aria-label^="More options for "]`
  - Expanded sub-chat links: `a[href^="/chat/"]`
- **Recents Chat List:**
  - Chat links: `a[href^="/chat/"]` *(exclude scheduled-task runs `a[href^="/scheduled-task/trig_"]`)*
  - Footer link: `a[href="/chats"]`
- **`/projects` Page List:**
  - `role="tabpanel"` → `role="list"[aria-label="Projects"]` → `role="listitem"` → `a[href^="/project/"]`
- **`/chats` Library List:**
  - `region[aria-label="Your library"]` → `a[href^="/chat/"]`
- *(Combined with previously verified `data-testid` hooks from `docs/claude-capture.md`: `[data-testid="sidebar"]`, `[data-testid="sidebar-recents"]`, `[data-testid="sidebar-projects"]`.)*
