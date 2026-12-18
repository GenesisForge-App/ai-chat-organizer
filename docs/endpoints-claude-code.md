# Claude Code (`https://claude.ai/code`) — Normalized Endpoint & Sections Specification

> **Source:** Reconciled from `docs/claude-code-capture.md` (read-only + `[TEST-EXT]` native Sections write capture, 2026-12-17).
> **Scope:** Strictly isolated to Claude Code mode (`/code`, `/code/*`) backed by native server-side **Sections** (`user_settings` / `ccd/dframe-store`). Never mixes with regular Claude Chat conversations (`/chat/*`) or Classic Chat Projects (`/project/*`).

---

## 1. Capabilities

| Capability | Value | Evidence |
|---|---|---|
| `moveIsOneWay` | `false` | Assign, direct reassign (`A → B`), and unassign (`Remove from section`) all work via `PUT user_settings`. |
| `deleteDeletesChats` | `false` | Deleting a non-empty section moves its sessions back to unassigned (`No folder`); zero sessions are deleted. |
| `folderTerm` | `"Section"` | Native Claude Code grouping term. |
| `requestDelayMs` | `500` | Serialized optimistic-locking write queue prevents checksum races. |

---

## 2. Mode Detection & SPA Switching

- **Transition Type:** Client-side SPA (`history.pushState`) with zero document reloads between Chat and Code.
- **Code Mode:** `location.pathname === "/code" || location.pathname.startsWith("/code/")` (cross-checked against `[role="radiogroup"][aria-label="Mode"] [role="radio"][aria-checked="true"]` starting with `"Code"` when present).
- **Chat Mode:** `/`, `/new`, `/chat/*`, `/projects`, `/project/*`, `/chats`, `/recents`.

---

## 3. Verified Endpoints

### A. List Claude Code Sessions
- **Method & URL:** `GET https://claude.ai/v1/code/sessions?statuses=active&statuses=paused&limit=50&include_pinned_beyond_page=true&omit_bound_device=true` (`&cursor=<next_cursor>` for page 2+)
- **Headers:** `CLAUDE_CODE_HEADERS` (`anthropic-version: 2023-06-01`, `anthropic-beta: ccr-byoc-2025-07-29`, `anthropic-client-feature: ccr`, `anthropic-client-platform: web_claude_ai`, `anthropic-client-version: 1.0.0`, `content-type: application/json`) + `x-organization-uuid: <ORG_ID>` + `credentials: "include"`.
- **Response:** `{ data: Session[], next_cursor?: string }`
  - `id`: `"cse_<SUFFIX>"` → URL `https://claude.ai/code/session_<SUFFIX>`, assignment key `"code:session_<SUFFIX>"`.
  - `title`: string
  - `status`: `"active" | "paused" | "archived" | ...`
  - `tags`: `string[]` (`"ui:pinned"` indicates pinned)
  - `last_event_at` / `updated_at` / `created_at`: ISO-8601 strings

### B. Read & Write Native Sections (`user_settings` / `ccd/dframe-store`)
- **Read:** `GET https://claude.ai/api/claude_code/organizations/<ORG_ID>/user_settings` (`credentials: "include"`)
  - Returns `{ userId, version, lastModified, checksum: "sha256:<HEX>", content: { entries: { "ccd/dframe-store": "<JSON>", ... } } }`.
- **Write:** `PUT https://claude.ai/api/claude_code/organizations/<ORG_ID>/user_settings`
  - **Headers:** `if-match: sha256:<PREV_CHECKSUM>`, `content-type: application/json`, `anthropic-client-platform: web_claude_ai`, `anthropic-client-version: 1.0.0` (`credentials: "include"`). No `anthropic-version`, `anthropic-beta`, `anthropic-client-feature`, or `x-organization-uuid`.
  - **Body (sends ONLY `ccd/dframe-store`, never clobbers other entries):**
    ```json
    { "entries": { "ccd/dframe-store": "<JSON_STRINGIFIED_STORE>" } }
    ```
  - **Response (HTTP `200`):** `{ checksum: "sha256:<NEW_HEX>", lastModified: "<ISO>" }`.
  - **Conflict handling:** On HTTP `412` or `409`, re-fetch fresh `user_settings`, re-apply transform, and retry up to 2 times.

### C. `ccd/dframe-store` Mutation Rules
- **Section ID format:** `cg-<UUID_V4>` with `mode: "code"` in `state.customGroups[]` and matching `kind: "manual"`, `v: 2` entry in `state.sidebarSections[]`.
- **Assignment key format:** `"code:session_<SUFFIX>"`.
- **Assign / Reassign:** Updates both `state.customGroupAssignments[key] = groupId` and `state.sidebarSections[].members[]` (`customGroupOrder` untouched for `mode: "code"`).
- **Unassign:** **Deletes** `state.customGroupAssignments[key]` (never sets `null`) and removes `key` from `sidebarSections[].members[]`.
- **Delete Section:** Removes from `customGroups[]` and `sidebarSections[]`, re-indexes `order` cleanly across remaining sections, and deletes member keys pointing to `groupId` from `customGroupAssignments`. Always preserves all `mode !== "code"` (e.g. `mode: "cowork"`) groups and built-in sections.
