# Claude Code (`https://claude.ai/code`) — Mode Detection & Session Discovery Specification

> **Discovery Mode:** Strictly read-only (zero existing sessions, repos, or Projects modified; no cloud coding containers launched).
> **Privacy:** All org/user/session/environment IDs, cookies, tokens, repo names (`<OWNER>/<REPO>`), and personal titles/section names are redacted.

---

## 1. Strict Mode Detection (Chat vs. Code vs. Cowork)

### Observed `location.pathname` Patterns
- **Claude (Chat) mode:**
  - Landing / New: `/new`
  - Individual chat: `/chat/<CHAT_ID>`
  - Projects list: `/projects`, `/cowork/projects`
  - Individual Classic Chat Project: `/project/<PROJECT_ID>`
  - Library / Scheduled views: `/chats`, `/recents`, `/artifacts`, `/scheduled-task`, `/scheduled-task/<TRIG_ID>`
- **Claude Code mode:**
  - Landing / New: `/code`
  - Individual Code session: `/code/session_<SESSION_SUFFIX>` *(URL uses `session_` prefix while API `id` uses `cse_`)*
  - Code Projects browse: `/code/projects/browse`
  - Beta Channel / Project detail: `/code/project/<CHAN_ID>`
  - Code sessions library: `/code/sessions` (e.g., `?view=history&tab=active&of=chats`, `?view=history&tab=archived&of=chats`)
  - Code routines: `/code/routines`
- **Cowork on web (`https://claude.ai`):**
  - There is **no** separate Cowork mode toggle or `/cowork` workspace route on `https://claude.ai` web (`https://claude.ai/cowork` redirects externally to `https://claude.com/product/cowork`).
  - `/cowork/projects` renders inside `Claude` mode (`radio "Claude"` checked).

### Transition Type (Chat ↔ Code)
- **Client-side SPA transition (`history.pushState`) — NO full page reload.**
  - Verified in DevTools Network: switching between `/new` and `/code` fired zero `document` requests.
  - **Architecture implication:** When `ClaudeCodeAdapter` is later added alongside `ClaudeAdapter`, `core/bootstrap.js` must listen for SPA route/mode transitions (`popstate` / `history.pushState` / mode-radiogroup mutation) to swap adapters cleanly without a reload.

### Stable Non-Hashed DOM Mode Indicators
- **Mode radiogroup:** `complementary[aria-label="Sidebar"]` → `[role="radiogroup"][aria-label="Mode"]` with two `[role="radio"]` controls:
  - Chat mode: radio matching `"Claude"` has `aria-checked="true"`
  - Code mode: radio starting with `"Code"` has `aria-checked="true"` *(Note: accessible name can include live status suffixes like `"Code, awaiting your input"`, so match prefix/substring rather than exact equality)*
- **Sidebar header brand link:**
  - Chat mode: `a[href="/new"]` (`"Claude"`)
  - Code mode: `a[href="/code"]` (`"Claude Code"`)
- **Mode-specific navigation `href` patterns:**
  - Chat mode: `a[href="/new"]`, `a[href="/cowork/projects"]`, `a[href="/artifacts"]`, `a[href="/scheduled-task"]`
  - Code mode: `a[href="/code"]`, `a[href="/code/projects/browse"]`, `a[href="/code/sessions?view=history&tab=active&of=chats"]`, `a[href="/code/routines"]`

---

## 2. List Claude Code Sessions

### Primary Endpoint (Active & Paused Code Sessions)
- **Method & URL:** `GET https://claude.ai/v1/code/sessions?statuses=active&statuses=paused&limit=50&include_pinned_beyond_page=true&omit_bound_device=true` (HTTP `200`)
- **Additional variants observed:**
  - Archived page 1: `GET /v1/code/sessions?statuses=archived&limit=50&omit_bound_device=true`
  - Archived page 2+ (pagination verified): `GET /v1/code/sessions?statuses=archived&limit=50&omit_bound_device=true&cursor=<NEXT_CURSOR>`
  - Pinned sessions: `GET /v1/code/sessions?tags=ui%3Apinned&limit=200&include_trigger_sessions=true&statuses=active&statuses=paused&statuses=failed&omit_bound_device=true`
  - Cowork-remote filter (Chat/Cowork background): `GET /v1/code/sessions?tags=cowork-remote&limit=30&statuses=active&statuses=paused&statuses=failed&omit_bound_device=true`

### Required Request Headers
- `anthropic-version`: `2023-06-01`
- `anthropic-beta`: `ccr-byoc-2025-07-29`
- `anthropic-client-feature`: `ccr`
- `x-organization-uuid`: `<ORG_ID>`
- `content-type`: `application/json`
- `anthropic-client-platform`: `web_claude_ai`
- `anthropic-client-version`: `1.0.0`
- `anthropic-client-capabilities`: `mfa_sms_v1, mfa_email_v1, plugin_reach_v2, saved_notice_line_v1, greeting_timed_line_v1, tawny_sandpiper_v1, visualize_as_mcp_app_v1, copper_inlet_v1`
- `anthropic-client-request-reason`: `mount` *(optional mount hint)*
- Plus same-origin session cookies (`credentials: "include"`).

### Response Wrapper & Pagination
```json
{
  "data": [ /* Session[] */ ],
  "next_cursor": "<BASE64_CURSOR>",
  "resume_token": "<BASE64_TOKEN>"
}
```
Pass URL-encoded `cursor=<next_cursor>` to fetch page 2+.

### Exact `Session` JSON Field Paths (`data[i]`)
- **ID:** `id` (`string`, format `"cse_<SESSION_SUFFIX>"`)
- **Title:** `title` (`string`)
- **URL route:** `https://claude.ai/code/session_<SESSION_SUFFIX>` (replace leading `cse_` with `session_`)
- **Status:** `status` (`"active" | "paused" | "archived" | ...`), `status_bucket`, `connection_status`, `worker_status`, `status_line`
- **Archived flag:** Represented via `status === "archived"` (no separate `is_archived` or `archived_at` field)
- **Pinned flag:** `"ui:pinned"` present in `tags[]`
- **Timestamps:** `created_at`, `updated_at`, `last_event_at` (ISO-8601 strings)
- **Repository & Environment Metadata:**
  - `environment_id`: `""` (local CLI/bridge) or `"env_<ID>"` (`anthropic_cloud`)
  - `environment_kind`: `"bridge" | "anthropic_cloud"`
  - `config.origin`: `"claude_code_cli"` (Code CLI/Remote Control) vs. `"web_claude_ai"` (`cowork-remote`)
  - `config.model`: `string`
  - `config.sources`: `[{ "type": "git_repository", "url": "https://github.com/<OWNER>/<REPO>", "revision": "<BRANCH>" }]`
  - `config.outcomes`: `[{ "type": "git_repository", "git_info": { "repo": "<OWNER>/<REPO>", "type": "github", "branches": [] } }]`
  - `external_metadata.current_branches`: `{ "<OWNER>/<REPO>": "<BRANCH>" }`
  - `external_metadata.worktree_state`: `{ "<OWNER>/<REPO>": { "branch", "head_sha", "is_dirty", "unpushed_count" } }`
  - `tags`: `string[]` (e.g., `"remote-control-repl"`, `"remote-control-sdk"`, `"config:no-git-repo"`, `"ui:pinned"`, `"machine-id:<UUID>"`)

### Strict Isolation Confirmed
- **Confirmed:** `GET /v1/code/sessions?statuses=active&statuses=paused&limit=50...` returns **ONLY Claude Code sessions** and never mixes in regular Chat conversations (`/chat/<CHAT_ID>`).

---

## 3. Session Rename & Server-Side Native Sections Discovery

### Session Rename Capability
- **`Rename`** (`menuitem "Rename"`, shortcut `r`) **is available** in the Code session context menu.
- **API Status: UNVERIFIED (Safety Stop).** Creating a throwaway session on `/code` defaults to launching an `anthropic_cloud` container runtime. Per safety rules against launching heavy cloud coding tasks or attaching real repos, no throwaway session was created and the Rename HTTP method/URL/payload remains unverified.

### Native Server-Side "Sections" Persistence (`user_settings`)
- **Discovery:** Claude Code already has native server-side **Sections** (`Move` → `Move to section` / `New section`), persisted in:
  - `GET https://claude.ai/api/claude_code/organizations/<ORG_ID>/user_settings` (HTTP `200`, header `anthropic-client-request-reason: settings_first_read`)
  - Response field `content.entries["ccd/dframe-store"]` (JSON-encoded string) stores:
    - `sidebarSections[]`
    - `customGroups[]` (`{ id, name, mode: "code" | "cowork" }`)
    - `customGroupAssignments` (mapping session IDs → custom group IDs)
- *(Write/PUT endpoint for updating `user_settings` / `ccd/dframe-store` was not executed in this read-only pass.)*

---

## 4. Native Code Session Context Menu Actions

Exact items observed on `More options for <SESSION_TITLE>`:
1. `Open in` (submenu)
2. `Pin` (`p`)
3. `Mark as unread` (`u`)
4. `Rename` (`r`)
5. `Copy link` (`c`)
6. `Move` (submenu):
   - `Move to section` (submenu listing custom sections as `menuitemradio "<SECTION_NAME>"` + `menuitem "New section"`)
   - `Continue in project` (submenu)
7. `Fork` (`f`)
8. `Share`
9. `Copy session ID`
10. `Archive` (`a`)
11. `Delete` (`Backspace`)

---

## 5. Sidebar DOM (`observeChanges()`)

- **Sidebar root:** `complementary[aria-label="Sidebar"]`
- **Mode guard:** `[role="radiogroup"][aria-label="Mode"] [role="radio"][aria-checked="true"]` starts with `"Code"` (and/or `location.pathname.startsWith("/code")`)
- **Code session row links (strictly Code sessions):** `a[href^="/code/session_"]`
- **Per-session menu trigger:** `button[aria-label^="More options for "]`
- **Section/group headers:** `heading[level="3"] > button` (`aria-expanded`), sibling `button[aria-label="Group and sort"]`, `button[aria-label^="New session in "]`
- **Isolation:** Regular chats (`a[href^="/chat/"]`) and Classic Chat Projects (`a[href^="/project/"]`) are absent from the DOM while in `Code` mode.


## Write Capture (Native Sections — `user_settings` / `ccd/dframe-store`)

> **Scope:** Strictly `[TEST-EXT]` sections (`[TEST-EXT] A`, `[TEST-EXT] B`) and one user-approved Code session (`<APPROVED_SESSION>`), restored to its exact prior unassigned state. Verified clean via fresh `GET user_settings` (`ignoreCache: true`) with zero `[TEST-EXT]` entries remaining and all pre-existing groups/entries intact.

### Verified Capabilities for `ClaudeCodeAdapter`
- **`moveIsOneWay: false`** — Assign, direct reassign (`A` → `B`), and unassign (`Remove from <Section>`) all work in single `PUT user_settings` calls.
- **`deleteDeletesChats: false`** — Deleting a non-empty section moves its sessions back to unassigned; no sessions are deleted.

---

### 1. `GET` & `PUT` Mechanics (`/api/claude_code/organizations/<ORG_ID>/user_settings`)

- **Read (`GET`):** `GET https://claude.ai/api/claude_code/organizations/<ORG_ID>/user_settings`
  - Conditional `GET` (`304`): sends `if-none-match: sha256:<HEX>`, receives response header `etag: "sha256:<HEX>"`.
  - Full `GET` (`200`): returns JSON:
    ```json
    {
      "userId": "string (UUID)",
      "version": "number (server-incremented integer; +1 per PUT)",
      "lastModified": "string (ISO-8601 UTC timestamp)",
      "checksum": "string (sha256:<64-hex>)",
      "content": {
        "entries": {
          "ccd/dframe-starred-cowork-remote": "string (JSON)",
          "ccd/dframe-store": "string (JSON)"
        }
      }
    }
    ```
- **Write (`PUT`):** `PUT https://claude.ai/api/claude_code/organizations/<ORG_ID>/user_settings`
  - **Required Request Headers:**
    - `if-match`: `sha256:<PREV_CHECKSUM>` *(unquoted `sha256:...` string matching previous `checksum`)*
    - `content-type`: `application/json`
    - `anthropic-client-platform`: `web_claude_ai`
    - `anthropic-client-version`: `1.0.0`
    - `anthropic-client-capabilities`: `mfa_sms_v1, mfa_email_v1, plugin_reach_v2, saved_notice_line_v1, greeting_timed_line_v1, tawny_sandpiper_v1, visualize_as_mcp_app_v1, copper_inlet_v1`
    - *(Note: `anthropic-version`, `anthropic-beta`, `anthropic-client-feature`, and `x-organization-uuid` are **not** sent on `user_settings`.)*
  - **Payload Scope:** Sends **ONLY** `ccd/dframe-store` (never sends `userId`, `version`, `lastModified`, `checksum`, or other `content.entries` keys like `ccd/dframe-starred-cowork-remote`):
    ```json
    {
      "entries": {
        "ccd/dframe-store": "<JSON_STRINGIFIED_STORE>"
      }
    }
    ```
  - **Optimistic Locking & Response (HTTP `200`):**
    - Client updates inner `updatedAt` (epoch ms) while keeping inner `version: 1`.
    - Server validates `if-match`, increments top-level `version` by `+1`, and returns:
      ```json
      {
        "checksum": "sha256:<NEW_64_HEX>",
        "lastModified": "<ISO_TIMESTAMP>"
      }
      ```

---

### 2. Create Section (`[TEST-EXT] A`, `[TEST-EXT] B`)

- **UI Entry Point (standalone, no session required):** Any sidebar `"Group and sort"` button → `"New section"`.
- **Generated ID Format:** `cg-<UUID_V4>` (`cg-<GROUP_ID>`).
- **Appended to `state.customGroups[]`:**
  ```json
  {
    "id": "cg-<GROUP_ID>",
    "name": "[TEST-EXT] A",
    "mode": "code"
  }
  ```
- **Inserted into `state.sidebarSections[]`** (immediately before the `"sessions"` section, incrementing `"sessions".order` by `+1`):
  ```json
  {
    "id": "cg-<GROUP_ID>",
    "kind": "manual",
    "v": 2,
    "name": "[TEST-EXT] A",
    "order": 4,
    "members": [],
    "sortBy": "recency",
    "ascending": false,
    "show": {
      "metadata": false,
      "emptyGroups": false,
      "sideChats": false,
      "slack": true,
      "terminal": true,
      "allRows": false
    },
    "collapsed": false,
    "shown": true
  }
  ```

---

### 3. Rename Section (`[TEST-EXT] A` → `[TEST-EXT] A Renamed`)

- Single `PUT .../user_settings` (HTTP `200`).
- **Payload Diff:** Updates **both** `state.customGroups[i].name` and `state.sidebarSections[j].name` to `"[TEST-EXT] A Renamed"`.

---

### 4. Assign, Reassign, and Unassign Session (`moveIsOneWay: false`)

- **Exact Session Key Format:** `"code:session_<SESSION_ID>"` *(uses the URL slug `session_<SESSION_ID>`, NOT `cse_<SESSION_ID>` and NOT a bare ID)*.
- **Assign to `[TEST-EXT] A` (`PUT`, HTTP `200`):**
  - `state.customGroupAssignments["code:session_<SESSION_ID>"] = "cg-<GROUP_A_ID>"`
  - `state.sidebarSections[A].members` → `["code:session_<SESSION_ID>"]`
  - `state.customGroupOrder`: **unchanged** (`mode: "code"` sections track members in `sidebarSections[].members[]`, not `customGroupOrder`).
- **Direct Reassign `[TEST-EXT] A` → `[TEST-EXT] B` (`PUT`, HTTP `200`):**
  - `state.customGroupAssignments["code:session_<SESSION_ID>"]` updated in place to `"cg-<GROUP_B_ID>"`.
  - Removed `"code:session_<SESSION_ID>"` from `state.sidebarSections[A].members` and added to `state.sidebarSections[B].members`.
- **Unassign (`Remove from [TEST-EXT] B`, `PUT`, HTTP `200`):**
  - Key `"code:session_<SESSION_ID>"` is **deleted** from `state.customGroupAssignments` (NOT set to `null`).
  - Removed `"code:session_<SESSION_ID>"` from `state.sidebarSections[B].members`.

---

### 5. Delete Section (Empty & Non-Empty — `deleteDeletesChats: false`)

- **Verbatim Empty Delete Modal (`alertdialog "Delete section?"`):**
  - Heading: `Delete section?`
  - Body: `“[TEST-EXT] B” will be removed. Nothing is in it.`
  - Buttons: `Cancel`, `Delete`
- **Verbatim Non-Empty Delete Modal (`alertdialog "Delete section?"`):**
  - Heading: `Delete section?`
  - Body: `“[TEST-EXT] A” will be removed. The 1 session in it moves back to your other sessions.`
  - Buttons: `Cancel`, `Delete`
- **Payload Diff (`PUT`, HTTP `200`):**
  - Removes the section from both `state.customGroups[]` and `state.sidebarSections[]` and re-indexes `order` on remaining sections.
  - Deletes any member keys belonging to that group from `state.customGroupAssignments`.
- **Verified Survival (`deleteDeletesChats: false`):** Confirmed `<APPROVED_SESSION>` survived completely untouched under `No folder` after deleting non-empty `[TEST-EXT] A`.
