# Project: Universal AI Chat Organizer (Chrome MV3 Extension)

## Architecture & Invariants
- Target: Manifest V3 Chrome extension working across Windows, macOS, and Linux.
- Zero external backend and zero database. The platform's native Projects/Notebooks are the sole source of truth.
- Nested folder hierarchy is encoded strictly in native Project/Notebook names using the delimiter `" / "` (space-slash-space).
- Sanitize user folder input by replacing raw `/` with ` - ` before writing to any platform.
- All injected UI MUST live inside a Shadow DOM (`attachShadow({ mode: "open" })`) so host CSS cannot break the panel and extension CSS cannot break host sidebars.
- Strictly follow the Adapter Pattern: UI, fuzzy search, delimiter tree (`core/tree.js`), and bulk action queue (`core/actions.js`) must remain 100% platform-agnostic.
- Never depend on obfuscated/hashed CSS classes (e.g., `.css-xxxx`). Use stable URL patterns, `role`, `aria-label`, `data-testid`, or internal JSON endpoints.

## Platform Safety Rules (Non-Negotiable)
- **Claude:** Regular Chat Projects (`/api/organizations/<ORG_ID>/projects`) have `moveIsOneWay: false` and `deleteDeletesChats: true` — always use the safe-delete evacuation flow (move chats to Uncategorized first, noting Project files and custom instructions will still be deleted) or require double confirmation. Cowork `/v1/code/channels` is a separate workflow system and out of scope.
- **Gemini:** `deleteDeletesChats: true` — block or double-confirm any notebook deletion so users never lose conversations accidentally.
- **Grok:** Scope Projects to `grok.com` only (never `x.com`); always create organizational Projects with blank custom instructions and zero attached files (`POST /rest/workspaces` body is just `{ name, kind }`). `moveIsOneWay: false` (add, direct reassign and `DELETE .../conversations/<CHAT_ID>` unfile are all verified) and `deleteDeletesChats: false`, BUT Grok leaves a dangling `workspaceId` on surviving chats that then 404 on open. `GrokAdapter.deleteProject` therefore always unassigns every chat in the Project first and aborts the delete if any unassign fails. Rename is a partial `{ name }` PUT; pagination is `nextPageToken` / `pageToken`.
- **ChatGPT:** Scope Projects to `chatgpt.com`, ids prefixed `g-p-` (`gizmo_type: "snorlax"`); Custom GPTs (`g-...`) are never listed as Projects and chats with such `gizmo_id` stay standalone. `moveIsOneWay: false` (move, reassign and unfile are one `PATCH /backend-api/conversation/<CHAT_ID>`; unfile sends `{"gizmo_id":""}`, not `null`) and `deleteDeletesChats: true` — always offer the safe-delete evacuation flow first (Project instructions/settings are still deleted, Library files are kept). Create Projects blank (`instructions: ""`). Rename is a FULL-object PATCH (`{ emoji, instructions, name, theme }`; name-only gets HTTP 422), so the adapter resends cached instructions and refuses to rename if they are not cached. Auth is `Authorization: Bearer` from `/api/auth/session` (+ `ChatGPT-Account-ID`); refresh once on 401.
- **Bulk actions:** Execute move/rename API calls sequentially with a 400–800 ms randomized delay between requests. Never fire unbounded `Promise.all` bursts against platform endpoints.

## Agent Testing Guardrails
- During `/browser` discovery or testing, NEVER rename, move, or delete existing user chats or real Projects/Notebooks.
- Only test write actions against throwaway chats/projects prefixed with `[TEST-EXT]`, and pause for user confirmation before any write mutation.
