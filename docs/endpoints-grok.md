# Grok (`https://grok.com`) — Projects Specification

> **Source:** Reconciled from `docs/grok-capture.md`, including its "Wire-Body Confirmation" section (2026-12-17). Code: `adapters/grokProtocol.js`, `adapters/grokAdapter.js`.
> **Capabilities:** `moveIsOneWay: false`, `deleteDeletesChats: false`, `requestDelayMs: 500`.
> **Quirk:** deleting a non-empty Project leaves a dangling `workspaceId` on its chats, and opening them gives "This project isn't available" (404). `GrokAdapter.deleteProject` therefore **unassigns every chat first** and aborts the delete if any unassign fails.

## Auth and headers

- Same-origin `fetch(url, { credentials: "include" })` from the isolated content script. **No `"world": "MAIN"` bridge.**
- Headers: `content-type: application/json` and `x-xai-request-id: <crypto.randomUUID()>`. No `Authorization`, no workspace header, and no `x-statsig-id` was seen.

## Endpoints

| Action | Request | Notes |
|---|---|---|
| List chats | `GET /rest/app-chat/conversations?pageSize=60[&pageToken=<T>]` | Response `{ conversations[], nextPageToken?, textSearchMatches[] }`. Filed chats appear here with `workspaceId`. No per-Project fan-out. |
| List Projects | `GET /rest/workspaces?pageSize=50&orderBy=ORDER_BY_LAST_USE_TIME&kind=WORKSPACE_KIND_ALL[&pageToken=<T>]` | Response `{ workspaces[], nextPageToken? }`. |
| Create | `POST /rest/workspaces` `{ "name", "kind": "WORKSPACE_KIND_UNIFIED" }` | New ID at `response.workspaceId`. Blank: no instructions, no files. |
| Rename | `PUT /rest/workspaces/<PROJECT_ID>` `{ "name" }` | Partial body. The response is the full object. |
| Add / reassign chat | `POST /rest/workspaces/<TARGET_ID>/conversations` `{ "conversationId" }` | Single ID. Reassigns directly from another Project. Response `{}`. |
| Remove chat | `DELETE /rest/workspaces/<PROJECT_ID>/conversations/<CHAT_ID>` | Response `{}`. |
| Delete Project | `DELETE /rest/workspaces/<PROJECT_ID>` | Response `{}`. Chats survive as standalone. |

## Field paths

- Chat: `conversationId` (id), `title`, `workspaceId` (omitted if standalone → `projectId: null`), `modifyTime` / `createTime`. URL `https://grok.com/c/<id>`.
- Project: `workspaceId` (id), `name`. URL `https://grok.com/project/<id>`.
- Pagination: the response key `nextPageToken` is passed back as the `pageToken` query parameter. It is omitted on the last page. The adapter guards with a `seenTokens` Set and a `maxPages` cap.

## Adapter behaviour

- `moveChat(id, projectId)` with a non-null target is a single POST. With `null` it looks up the chat's current Project (cache from the last list, else a refetch) and sends the DELETE. A chat that is already standalone is a no-op.
- `deleteProject(id)` lists chats, unassigns each one filed in `<PROJECT_ID>` (waiting `requestDelayMs` between calls), then deletes the Project. If any unassign fails, it throws and does **not** delete the Project.
- Because `deleteDeletesChats` is false, `core/actions.js` shows its plain delete confirmation. The evacuation runs inside the adapter.

## Sidebar DOM (`observeChanges`)

Observe `[aria-label="App navigation"]`, falling back to `aside`. Inside it there are no hrefs and no `data-testid`. Stable hooks are `button[aria-expanded]` (Bots, Projects, Chats), `button[aria-label="Projects options"]`, `button[aria-label="New project"]`, `button[aria-label="Chats options"]` and `button[aria-label^="Actions for "]`. Hover-only actions are not required for observation.

## Not verified

- The enum value for a "From X" chat (`creationSource`).
- Whether imagine-kind chats (`kind: CONVERSATION_KIND_IMAGINE`) should be hidden; they are currently listed.
- Behaviour of the adapter against the live UI (next step is the `[TEST-EXT]` Chrome check).
