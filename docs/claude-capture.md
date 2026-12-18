# claude.ai capture (2026-12-17)

Captured on `https://claude.ai` by hooking `fetch` in the page. I recorded method, URL, header **names**, request bodies and response **shapes** only. UUIDs are shown as `<ORG_ID>`, `<ID>` and so on. Cookies, tokens and header values are not recorded. Only `[TEST-EXT]` items were created, changed or deleted. No adapter or source file was edited.

## Verdict

This account uses the **new Projects beta** ("Project coordinator · Beta", `/cowork/projects`), not only classic Projects.

- The new Projects are called **channels**. They live under a **non-standard REST namespace `/v1/code/channels`**, not under `/api/organizations/<ORG_ID>/projects`.
- Moving a chat into a project is a **copy-import**. The original chat is archived and scheduled for deletion in 14 days. Nothing in the UI moves it back or between projects, so **`moveIsOneWay: true`**.
- Classic Projects endpoints (`/api/organizations/<ORG_ID>/projects?...`) also still exist. The "Move to project" submenu lists both kinds. Channels show as `menuitem`, classic projects as `menuitemradio`. I did **not** test moving into a classic project, because that would touch real data.

## Auth, headers, org ID

| Item | Finding |
|---|---|
| Org ID discovery | Cookie **name** `lastActiveOrg` exists (value not read). `GET /api/organizations/<ORG_ID>` is called on load. The ID is embedded in every `/api/organizations/<ORG_ID>/...` URL and sent as the `x-organization-uuid` header on `/v1/code/*` and `/claudeai-rpc/*`. No separate `/bootstrap` call was seen. How the ID is first resolved on a cold load was not verified. |
| `/api/*` calls | `credentials: "include"` plus these headers on every call: `anthropic-client-sha`, `anthropic-client-version`, `anthropic-client-build`, `anthropic-client-platform`, `anthropic-client-capabilities`, `anthropic-device-id`, `anthropic-anonymous-id`, `x-activity-session-id`, `content-type`. I did not test which of these are strictly required, and there was no CSRF header. |
| `/v1/code/*` (channels) | The same set plus `anthropic-version`, `anthropic-beta`, `anthropic-client-feature` and `x-organization-uuid`. The page's own `fetch` init did not set `credentials`, so cookies are presumably sent same-origin by default. |
| `/claudeai-rpc/anthropic.bard.api.v1alpha.ConversationService/*` | Connect/protobuf (`content-type: application/proto`, header `connect-protocol-version`, `x-organization-uuid`). Used for chat create, stream and viewing: `GetNewConversationDefaults`, `PerformAction`, `StreamTimeline`, `ReportViewing`. Binary protobuf bodies, **not documented**. A chat can't be created with plain REST on this account. |

## List chats

`GET /api/organizations/<ORG_ID>/chat_conversations_v2?limit=30&offset=0&archived=false&light_settings=true&short_summaries=true`

- Page 2: `offset=30`. The response also has `next_cursor`, but the web app used `offset`. Observed after sidebar and list scroll.
- Archived chats: `archived=true`.
- Response: `{ data: [...], has_more: boolean, next_cursor: string }`.
- Item fields:
  - `uuid`: string, the chat ID.
  - `name`: string, the title.
  - `created_at`, `updated_at`, `last_read_at`, `last_settled_at`: string.
  - `is_archived`, `is_starred`, `is_temporary`: boolean.
  - `model`, `platform`, `summary`: string.
  - `project`: `null` for standalone chats. This account had no classic-project chat to inspect, so the object shape is unknown.
  - `settings`: object.
- The chats copied into a channel are **not** in this list. The original is returned only under `archived=true` until its 14-day deletion.
- Chats inside a classic project: not verified.

## List projects

- Classic: `GET /api/organizations/<ORG_ID>/projects?include_harmony_projects=true&limit=200&starred=true&with_own_projects=true`. Response `{ starred: [], own: [...] }`.
- Beta, active and archived: `GET /api/organizations/<ORG_ID>/projects_v2?limit=30&offset=0&filter=is_creator&order_by=latest_activity&is_archived=<true|false>&include_has_archived=true`. Only the archived variant was observed.
- Response `{ data: [...], pagination: { total, limit, offset, has_more }, has_archived: boolean }`.
- Item fields:
  - `uuid`: string, the project ID.
  - `name`, `description`: string.
  - `is_private`, `is_starred`, `is_starter_project`, `is_harmony_project`: boolean.
  - `archived_at`: string.
  - `archiver`, `creator`: `{ uuid, full_name }`.
  - `created_at`, `updated_at`: string.
  - `permissions`: string[].
  - `docs_count`, `files_count`: null in my sample.
  - `moved_to`: null.
- The `/code/project/chan_<ID>` URLs and the `/v1/code/channels/...` endpoints use `chan_...` IDs. They do not match `uuid`. The mapping was not verified.
- There is **no `is_archived` field**. Archived state is `archived_at` plus the query filter. No instructions or `prompt_template` field is present, and no chat counts (`docs_count` and `files_count` are null).
- The `/v1/code/channels` list endpoint was not captured.

## Create project (beta)

`POST /v1/code/channels`

```json
{"allow_worker_chrome":true,"name":"[TEST-EXT] A","visibility":"private","icon":"Lock","color":"blue","billing_product":"cowork"}
```

- The UI sent this from the name-only dialog. The "Project coordinator" switch was left at its default of on, so this may add a coordinator session.
- The response body was not recorded. The new ID is `chan_<ID>` (seen in the redirect to `/code/project/chan_<ID>`).

## Rename project

`PATCH /v1/code/channels/chan_<ID>` with body `{"name":"[TEST-EXT] A Renamed"}`. This is a **partial update of `name` only**, not the full object.

## Move, reassign, remove chat

- Menu label on a standalone chat: **"Move to project"**, not "Add to project".
- Modal text: *"Move this chat to [project]? A copy of this chat will be moved to [project]. The original will be archived and scheduled for deletion in 14 days."*, with buttons "Cancel" and "Move chat".
- Calls that fire:
  1. `POST /v1/code/channels/thread_import_check` with `{"source":{"type":"chat","conversation_id":"<CHAT_ID>"}}`.
  2. `POST /v1/code/channels/chan_<ID>/threads:import` with `{"conversation_id":"<CHAT_ID>","original_delete_days_shown":14,"blocked_files":"ask"}`.
  3. `POST /v1/code/channels/thread_import_report` fires several times with telemetry bodies. It is not needed.
- Result: a thread inside the project, with ID `cmsg_...`. The original chat gets an "Archived" banner. Its menu has only Rename and Delete.
- The thread's menu has no move, remove or unarchive option. Items: Previous/Next thread, Open in new window, Share, Rename, Pin, Add a reminder, Resolve, Delete.
- **Verdict: `moveIsOneWay: true`.** There is no UI path to B, back to standalone, or to unarchive the original. I did not move to B because the UI offers no way to. Remove-to-standalone has no endpoint.

## Archive and delete project

- Archive: `POST /v1/code/channels/chan_<ID>/archive` with body `{}`. Modal: *"Archive “[name]”? Work running in the cloud for this project will stop, and its threads will be archived and become read-only. You can unarchive the project from the projects page, but interrupted replies won't resume on their own."*
- Archived projects are listed under `/cowork/projects?category=mine&archived=true`. Their menu: Open in new tab, Copy link, Settings, **Unarchive**, **Delete**. So archiving does **not** remove or change the delete option. The unarchive endpoint was not captured.
- Delete: `DELETE /v1/code/channels/chan_<ID>` (no body). Same modal on active and archived projects: *"Delete “[name]”? This project and its threads will be removed from Claude. This can’t be undone. Chats and cloud sessions you moved here will be deleted too. Anthropic keeps a copy on its servers according to our data usage policy."*
- Deleting the project also removed the original archived chat. That chat's page then redirected to `/new`. I did not capture a separate chat-delete call.

## Sidebar DOM (for `observeChanges`)

| Element | Selector |
|---|---|
| Sidebar root | `[data-testid="sidebar"]` |
| Projects section | `[data-testid="sidebar-projects"]` |
| Recents section | `[data-testid="sidebar-recents"]` |
| Pinned rows | `[data-testid="sidebar-pinned"]`, `[data-testid="nav-pin-rows"]` |
| Chat link | `a[href^="/chat/"]` (the UUID is in the `href`) |
| Project link | `a[href^="/code/project/chan_"]` |
| Row menu button | `button[aria-label^="More options for "]` (the name follows the label) |
| Chat header menu | `[data-testid="chat-title-menu"]` |
| Menu items | `[role="menuitem"]` (text has the shortcut letter appended, e.g. `RenameR`). Match with `includes`, not `startsWith`. |
| Projects page | `a[href="/cowork/projects"]` |

- Row menu buttons only become interactive on hover.
- The sidebar highlights the real names of your chats and projects. Do not log these.

## Not triggered or not verified

- Chat creation request body: protobuf, not decoded.
- Create-project response body and the `/v1/code/channels` list endpoint.
- Unarchive endpoint.
- Active-project list (`is_archived=false`) was inferred from the archived variant.
- Moving a chat into a classic project, and `project` object shape on a conversation.
- Which headers are strictly required for `/api` and `/v1/code` calls.

## Cleanup

Verified with read-only GETs: zero `[TEST-EXT]` or "Ping" chats remain in active or archived chats, and zero `[TEST-EXT]` projects remain in active or archived lists.


## Follow-up Capture (2026-12-17)

Strictly scoped `[TEST-EXT]` capture closing the 4 remaining gaps. All real org UUIDs, channel/chat/thread/session/agent/user IDs, personal titles, cookies, and tokens are redacted (`<ORG_ID>`, `<CHAN_ID>`, `<CHAT_ID>`, `<CMSG_ID>`, `<CSE_ID>`, `<CAGT_ID>`, `<USER_ID>`).

### 1. List Beta Projects (Channels) Returning `chan_<ID>`

- **Primary Endpoint (observed on `/cowork/projects`, `/new`, and `/code/projects/browse`):**
  - `GET https://claude.ai/v1/code/channels?scope=joined&include_members=true&include_archived=true&limit=200&include_needs_attention_thread_count=true` (HTTP `200`)
- **Secondary Endpoint (observed on `/code/projects/browse`):**
  - `GET https://claude.ai/v1/code/channels?scope=all&include_members=true&limit=200` (HTTP `200`)
- **Query & Pagination Params:**
  - `scope`: `"joined"` | `"all"`
  - `include_members`: `"true"`
  - `include_archived`: `"true"` (on `scope=joined`)
  - `include_needs_attention_thread_count`: `"true"` (on `scope=joined`)
  - `limit`: integer (UI sends `200`)
  - `cursor`: opaque cursor string from `next_cursor` (verified via `?limit=1&cursor=<next_cursor>`; `after` and `page_token` were ignored)
- **Response Top-Level JSON:**
  - `{ "data": Channel[], "next_cursor"?: string, "offered_runtimes": [] }` (`next_cursor` omitted on final page)
- **Channel Item Field Paths (`data[]`):**
  - `data[].id` → `string` (`chan_<ID>`)
  - `data[].name` → `string`
  - `data[].archived_at` → `string | null` (ISO-8601 timestamp when archived, `null` when active)
  - `data[].disabled_at` → `string | null`
  - `data[].disabled_by_plan` → `boolean`
  - Additional fields: `visibility`, `thread_count` (`string`), `needs_attention_thread_count` (`string`), `created_at`, `updated_at`, `last_activity_at`, `last_message_at`, `caller_own_project` (`boolean`), `caller_relations` (`string[]`), `channel_session_id` / `overview_session_id` (`<CSE_ID>`), `agent_id` (`<CAGT_ID>`), `icon`, `color`, `memory_enabled` (`boolean`), `from_chat`.

### 2. `POST /v1/code/channels` Response Schema

- **Request:** `POST https://claude.ai/v1/code/channels`
  ```json
  {
    "allow_worker_chrome": true,
    "name": "[TEST-EXT] Probe",
    "visibility": "private",
    "icon": "File",
    "color": "blue",
    "billing_product": "claude_code"
  }
  ```
- **HTTP Status:** `200`
- **Exact Path to Newly Created ID:** `channel.id` (`chan_<ID>`) — top-level key is **`channel`**, NOT `data`.
- **Response JSON Structure & Types:**
  ```json
  {
    "channel": {
      "id": "string (chan_...)",
      "name": "string",
      "topic": "string",
      "visibility": "string",
      "icon": "string",
      "color": "string",
      "template": "string",
      "agent_id": "string (cagt_...)",
      "created_by_account_id": "string (user_...)",
      "created_at": "string (ISO-8601)",
      "updated_at": "string (ISO-8601)",
      "last_activity_at": "string (ISO-8601)",
      "archived_at": "string | null",
      "disabled_at": "string | null",
      "device_protected_at": "string | null",
      "disabled_by_plan": "boolean",
      "caller_own_project": "boolean",
      "caller_relations": ["string"],
      "memory_enabled": "boolean",
      "pause_offered": "boolean",
      "tasks_multiplayer": "boolean",
      "routine_feedback_available": "boolean",
      "card_draft_edits_taken": "boolean",
      "members_truncated": "boolean",
      "thread_count": "string",
      "last_message_seq": "string",
      "last_timeline_seq": "string",
      "members": ["unknown"],
      "membership": {
        "account_id": "string (user_...)",
        "role": "string",
        "joined_at": "string (ISO-8601)",
        "last_active_at": "string | null",
        "notify_level": "string",
        "notify_settings": "null | object",
        "effective_notify_settings": "null | object",
        "unavailable_notify_kinds": ["string"]
      },
      "context_sources": ["unknown"],
      "custom_views": ["unknown"],
      "default_plugin_ids": ["string"],
      "default_skill_ids": ["string"],
      "groups": ["unknown"],
      "guests": ["unknown"],
      "in_call_account_ids": ["string"],
      "private_chat_features": ["unknown"],
      "unavailable_actions": ["string"],
      "from_chat": "null | unknown",
      "slack_agent": "null | unknown"
    }
  }
  ```

### 3. List Threads Inside a Beta Channel

- **Endpoint:** `GET https://claude.ai/v1/code/channels/<CHAN_ID>/timeline?limit=200&thread_roots_only=true` (HTTP `200`)
- **Pagination Params:** `limit=200` plus `cursor=<next_cursor>` when `next_cursor` is present (verified with `?limit=1` → `next_cursor` advances pages and is omitted on the last page).
- **Response Top-Level JSON:**
  - `{ "began_composed_served": boolean, "data": TimelineMessage[], "linked_sessions": unknown[], "next_cursor"?: string }`
- **Exact JSON Field Paths (`data[]`):**
  - Thread ID (`cmsg_<ID>`): `data[].id` (equals `data[].thread_root_id`)
  - Thread Title: `data[].bound_sessions[0].title`
  - Prompt / Preview Text: `data[].body`
  - Channel ID: `data[].channel_id` (`chan_<ID>`)
  - Flags & Timestamps: `data[].has_thread` (`boolean`, `true`), `data[].in_timeline` (`boolean`, `false` for moved chat), `data[].reply_count` (`string`), `data[].created_at` (`string`), `data[].last_reply_at` (`string`)
  - Bound Session Metadata: `data[].bound_sessions[0].id` (`cse_<ID>`), `.status`, `.status_bucket`, `.share_link_offered`
- **URL Routing Pattern:**
  - Opening a thread routes to `/code/project/<CHAN_ID>?thread=<CMSG_ID>`
  - Thread messages load via `GET /v1/code/channels/<CHAN_ID>/threads/<CMSG_ID>?limit=200&newest_first=true&include_draft=true`
- **Coordinator / System Message Filtering:**
  - With `thread_roots_only=true`, coordinator/system notices do **not** appear in `data[]` (empty channel returned `[]`; channel with one moved chat returned only that `cmsg_<ID>` thread root).
  - Without `thread_roots_only=true`, `data[]` contains system notices (`server_notice: true`, `has_thread: false`, `in_timeline: true`) and omits moved threads (`in_timeline: false`).
  - Always query `?limit=200&thread_roots_only=true` and defensively filter `item.has_thread === true && !item.server_notice`.

### 4. `/v1/code/*` Static Headers & Cold-Load `<ORG_ID>`

- **Non-Secret Request Headers on `GET`/`POST /v1/code/channels...` and `/timeline`:**
  - `anthropic-version`: `2023-06-01`
  - `anthropic-beta`: `ccr-byoc-2025-07-29`
  - `anthropic-client-feature`: `ccr`
  - `content-type`: `application/json`
  - `x-organization-uuid`: `<ORG_ID>` (sent on both `GET` and `POST` `/v1/code/*` calls)
  - `anthropic-client-platform`: `web_claude_ai`
  - `anthropic-client-version`: `1.0.0`
  - `anthropic-client-capabilities`: `mfa_sms_v1, mfa_email_v1, plugin_reach_v2, saved_notice_line_v1, greeting_timed_line_v1, tawny_sandpiper_v1, visualize_as_mcp_app_v1, copper_inlet_v1`
  - *(Note: `POST /v1/code/channels` also sends an `idempotency-key` UUID header.)*
- **Cold-Load `<ORG_ID>` Discovery:**
  - **Primary (verified):** `document.cookie` **exposes `lastActiveOrg`** to JavaScript (not `HttpOnly`), so isolated-world content scripts can read `<ORG_ID>` directly without a `"world": "MAIN"` bridge.
  - **Fallback (`GET /api/organizations`, HTTP `200`):** Returns `Organization[]`. Pick the org where `Array.isArray(org.capabilities) && org.capabilities.includes("chat")` and read `org.uuid`.

### 5. Follow-up Cleanup Verification

- Deleted `[TEST-EXT] ping` (`<CHAT_ID>`) from archived chats and deleted `[TEST-EXT] Probe` (`<CHAN_ID>`).
- Verified via `GET /v1/code/channels?scope=joined&include_members=true&include_archived=true&limit=200&include_needs_attention_thread_count=true` and `GET /api/organizations/<ORG_ID>/chat_conversations_v2` (active + archived) that zero `[TEST-EXT]` channels or chats remain.
