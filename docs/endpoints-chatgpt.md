# ChatGPT (`https://chatgpt.com`) — Projects Specification

> **Source:** Reconciled from `docs/chatgpt-capture.md`, including its "Wire-Body Confirmation" section (2026-12-18). Code: `adapters/chatgptProtocol.js`, `adapters/chatgptAdapter.js`.
> **Capabilities:** `moveIsOneWay: false`, `deleteDeletesChats: true`, `requestDelayMs: 500`.
> **Safe delete:** `core/actions.js` offers "move chats to Uncategorized first, then delete" (default) or a double-confirmed permanent delete. The adapter's `retainedAssetsWarning` says the Project's instructions and settings are still deleted and Library files are kept.

## Auth

- `GET /api/auth/session` (same-origin, `credentials: "include"`) → `accessToken` and `account.id`. Cached in the adapter. On HTTP 401 the session is refreshed once and the request retried.
- Headers on `/backend-api/*`: `Authorization: Bearer <accessToken>`, `Content-Type: application/json`, and `ChatGPT-Account-ID: <accountId>` when present. Cookies alone return an empty list. No Sentinel/PoW headers are needed on these routes. No `"world": "MAIN"` bridge.

## Endpoints

| Action | Request | Notes |
|---|---|---|
| List chats | `GET /backend-api/conversations?offset=N&limit=20&order=updated&is_archived=false&is_starred=false&exclude_conversation_origin=tpp&expand=false&hide_snorlax=false` | `{ items[], total, limit, offset }`. Filed chats appear here via `gizmo_id`. Offset pagination. |
| List Projects | `GET /backend-api/gizmos/snorlax/sidebar?conversations_per_gizmo=5&limit=20&owned_only=false&include_local_thread_placeholders=true[&cursor=C]` | `{ items[], cursor }`. Only `g-p-` ids with `gizmo_type: "snorlax"` count as Projects. |
| Create | `POST /backend-api/projects` `{ emoji: null, instructions: "", memory_scope: "unset", name, theme: null }` | New ID at `resource.gizmo.id`. |
| Rename | `PATCH /backend-api/projects/<PROJECT_ID>` `{ emoji, instructions, name, theme }` | **Full object.** A name-only body returns 422. Resend the cached values from the list or the Project's instructions are wiped. |
| Move / reassign | `PATCH /backend-api/conversation/<CHAT_ID>` `{ gizmo_id: "g-p-<TARGET>" }` | Response `{ success: true }`. |
| Remove (unfile) | same endpoint, `{ gizmo_id: "" }` | Empty string, not `null`. |
| Delete Project | `DELETE /backend-api/gizmos/<PROJECT_ID>` | `{ deleted: true }`. Deletes the contained chats. |

## Field paths

- Chat: `id`, `title`, `gizmo_id` (`g-p-...` means filed; any other value or `null` is standalone), `update_time` / `create_time`. URLs: `/c/<id>` standalone, `/g/g-p-<id>/c/<id>` filed.
- Project: `items[].gizmo.gizmo.id`, `.display.name`, `.display.emoji`, `.display.theme`, `.instructions`, `.is_archived`, `.gizmo_type`.
- Pagination guards: offset stops on `total`, a short page, an empty page or a repeated offset. The cursor stops on a missing cursor, a repeated cursor (`seenCursors`) or the `maxPages` cap.

## Sidebar DOM (`observeChanges`)

Observe only `nav[aria-label="Chat history"]` (no `document.body` fallback). The adapter re-attaches if the nav element is replaced during an SPA transition. Inside it there are no `data-testid` attributes. Stable hooks are `a[href^="/c/"]`, `a[href*="/g/g-p-"]`, `[role="group"][aria-label]`, `button[aria-label^="Project actions for "]` and `[role="list"][aria-label^="Chats in "]`.

## Not verified

- Reassign A → B was not run live (one throwaway Project only). The wire body is inferred from move.
- Whether archived Projects appear in the sidebar list (`isArchived` is carried through when present).
- Adapter behaviour against the live UI (next step: `[TEST-EXT]` Chrome check).
