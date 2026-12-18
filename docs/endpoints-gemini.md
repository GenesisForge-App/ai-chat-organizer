# Gemini (`https://gemini.google.com`) — Endpoint & DOM Discovery Specification

> **Discovery Status:** Complete (Read-Only + `[TEST-EXT]` Write-Discovery + `f.req` Capture on build `boq_gemini-web-uiserver_20261216.15_p0`, 2026-12-17). All `[TEST-EXT]` items cleaned up and verified.
> **Platform Safety Invariant (`AGENTS.md`):** `deleteDeletesChats: true` — **CONFIRMED.** Deleting a Notebook permanently deletes all chats and sources inside it from both Gemini and NotebookLM.

> **Envelope for every `batchexecute` call:**
> `f.req = [[[RPC_ID, "<JSON-string of inner args>", null, "generic"]]]` & `at = <WIZ_global_data.SNlM0e>`

---

## 1. List Chats Endpoint

### A. Primary Sidebar / Notebook RPC (`batchexecute`, `rpcids=MaZiqc`)
- **Method:** `POST`
- **URL:** `https://gemini.google.com/_/BardChatUi/data/batchexecute`
- **Query Parameters:**
  - `rpcids`: `MaZiqc`
  - `source-path`: URL-encoded route (`%2Fapp` for ungrouped/sidebar `All` chats; `%2Fnotebook%2F<uuid>` for chats inside a specific Notebook)
  - `bl`: Boq build label (e.g. `boq_gemini-web-uiserver_20261216.15_p0`, from `WIZ_global_data.cfb2h`)
  - `f.sid`: Session ID (from `WIZ_global_data.FdrFJe`)
  - `hl`: UI language (e.g. `en`)
  - `_reqid`: Incrementing request counter
  - `rt`: `c` (chunked response framing)
- **Required Headers:**
  - `content-type: application/x-www-form-urlencoded;charset=utf-8`
  - `x-same-domain: 1`
  - `origin: https://gemini.google.com/`
  - `referer: https://gemini.google.com/`
  - Same-origin Google session `Cookie` (`credentials: "include"`)
- **Verified `f.req` Inner Args:**
  - **Page 1 (on load):** `[26,null,[null,null,1,null,null,null,null,null,null,1]]`
  - **Page 2+ (sidebar scrolled to bottom):** `[20,"<CURSOR>",[null,null,1,null,null,null,null,null,null,1]]`
  - **Post-delete refresh:** `[1,"<CURSOR>",[null,null,1,null,null,null,null,null,null,1]]`
- **Response Framing & JSON/Array Paths:**
  - Prefixed with `)]}'\n\n<len>\n`, containing `[["wrb.fr","MaZiqc","<JSON-encoded-array>",null,null,null,"generic"], ...]`.
  - Parsed `MaZiqc` payload:
    - `data[0]`: `null`
    - `data[1]`: Next-page cursor string or `null` *(unverified when non-null — see Unverified Assumptions below)*
    - `data[2]`: Array of conversation tuples:
      - `id`: `entry[0]` (`"c_<CHAT_ID>"`)
      - `title`: `entry[1]` (string; trim trailing `"\n"` if present)
      - `url`: `https://gemini.google.com/app/${entry[0].replace(/^c_/, "")}`
      - `updatedAt`: `entry[5]` (`[epochSeconds, nanos]`)
      - `nativeFolderId`: `entry[7]` (`"notebooks/<uuid>"` when assigned to a Notebook, or `null` when uncategorized)
      - `lastResponseId`: `entry[21]` (`"rc_<hex>"`)
- **Important Behavior:** Moving a chat into a Notebook removes it from the sidebar `All` (`Recent chats`) list; it appears under `/notebook/<uuid>` (and is returned by `MaZiqc` for that notebook).

### B. Search / GraphQL Chats Endpoint (`GEMINI_WEB_GRAPHQL`)
- **Triggered by:** Opening `"Search chats"` in the sidebar.
- **Method:** `GET`
- **URL:** `https://gemini.google.com/_/BardChatUi/graphql/schemas/GEMINI_WEB_GRAPHQL/executeQuery`
- **Query Parameters:**
  - `query_signature`: Persisted GraphQL query hash (client-versioned)
  - `variables`: `{"query":"","queryEmpty":true,"includeEnterpriseStatus":true,"excludeMonothreadTaskConversations":false,"searchHistoryPageSize":50}`
- **Required Headers:**
  - `accept: application/json`
  - `referer: https://gemini.google.com/`
  - Same-origin Google session `Cookie` (`credentials: "include"`)
- **Response JSON Paths (`[0].data.viewer.conversations.edges[i]`):**
  - `id`: `node.conversationId` (`"c_<hex>"`)
  - `title`: `node.title`
  - `url`: `https://gemini.google.com/app/${node.conversationId.replace(/^c_/, "")}`
  - `nativeFolderId`: `node.projectId` (`"notebooks/<uuid>"` or `null`)
  - `updatedAt`: `node.timestamp` (ISO-8601 string)
  - `cursor`: `edges[i].cursor` (opaque pagination cursor, e.g. `"grc2...."`)

---

## 2. List Native Projects / Notebooks Endpoint

- **Protocol:** `batchexecute` (`rpcids=CNgdBe`)
- **Method:** `POST`
- **URL:** `https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=CNgdBe&source-path=%2Fapp&bl=<cfb2h>&f.sid=<FdrFJe>&hl=en&_reqid=<seq>&rt=c`
- **Required Headers:** Standard `batchexecute` headers (`content-type: application/x-www-form-urlencoded;charset=utf-8`, `x-same-domain: 1`, `origin`, `referer`, `credentials: "include"`).
- **Verified `f.req` Inner Args (3 variants observed):**
  - `[2,["en"],0]` (seen on load)
  - `[1,["en"],0]` (seen on load)
  - `[2,["en"],0,null,[2]]` (**primary candidate** — seen on load and after a Notebook delete; verify against response structure on live load)
- **Response JSON/Array Paths:**
  - Note: Auxiliary `CNgdBe` calls on `/app` can return `[null,null,null,null,[4,[...]]]`, so guard with `Array.isArray(payload[2])`.
  - `payload[2]`: Array of Notebook records `nb`:
    - `id`: `nb[0]` — `"notebooks/<uuid>"` (UI route is `/notebook/<uuid>`)
    - `name`: `nb[1][0]` — string (e.g. `"[TEST-EXT] Folder B"`)
    - `type`: `nb[1][12][0]` — integer (`2`)
    - `emoji`: `nb[1][14][0]` — string or `null`
    - `timestamps`: `nb[1][14][1]` and `nb[1][14][4]` (`[epochSeconds, nanos]`)

---

## 3. Create Native Project / Notebook Endpoint

- **Protocol:** `batchexecute` (`rpcids=oMH3Zd`) — *does NOT use `GEMINI_WEB_GRAPHQL`*.
- **Method:** `POST`
- **URL:** `https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=oMH3Zd&source-path=%2Fnotebooks%2Fcreate&bl=<cfb2h>&f.sid=<FdrFJe>&hl=en&_reqid=<seq>&rt=c`
- **Required Headers:** Standard `batchexecute` headers.
- **Verified `f.req` Inner Args (blank instructions, zero source files):**
  ```json
  [["<TITLE>","",null,null,null,null,null,null,0,null,1,null,null,null,null,null,[2,null,null,null,1]]]
  ```
- **Response JSON/Array Paths:**
  - `payload[0]`: `"notebooks/<uuid>"` (newly created Notebook ID)
  - `payload[1]`: `true`
- **Follow-up Detail RPC:** `HcT8bb` (`source-path=%2Fnotebook%2F<uuid>`) returns full metadata for the single notebook.

---

## 4. Rename Native Project / Notebook Endpoint

- **Protocol:** `batchexecute` (`rpcids=kHv0Vd`)
- **Method:** `POST`
- **URL:** `https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=kHv0Vd&source-path=%2Fnotebook%2F<uuid>&bl=<cfb2h>&f.sid=<FdrFJe>&hl=en&_reqid=<seq>&rt=c`
- **Required Headers:** Standard `batchexecute` headers.
- **Verified `f.req` Inner Args:**
  ```json
  [
    "notebooks/<NOTEBOOK_UUID>",
    [
      "<NEW_TITLE>",
      "",
      "",
      null,
      null,
      null,
      null,
      null,
      0,
      0,
      1,
      null,
      [null, null, 0, 1, 0],
      null,
      null,
      0,
      [2, null, null, null, 1],
      null,
      ["📔", null, null, null, null, null, 1]
    ]
  ]
  ```
  - **Important:** `kHv0Vd` sends the full Notebook metadata object, not just the title. Always preserve existing metadata fields from cached `CNgdBe` / `HcT8bb` data rather than overwriting them with defaults.
- **Response JSON/Array Paths:**
  - `payload`: `[true]` (followed by `HcT8bb` returning the updated notebook metadata).

---

## 5. Move / Reassign / Remove Chat Endpoint

- **Protocol:** Unified `batchexecute` RPC (`rpcids=MUAZcd`) handles **all three operations**:
  1. **Add chat to Notebook** (`null` -> `"notebooks/<uuid>"`)
  2. **Reassign chat directly between Notebooks** (`"notebooks/<uuidA>"` -> `"notebooks/<uuidB>"` in one request)
  3. **Remove chat back to Uncategorized** (`"notebooks/<uuid>"` -> `null`, no confirmation dialog, restores chat to sidebar `All`)
- **Method:** `POST`
- **URL:** `https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=MUAZcd&source-path=%2Fapp%2F<chatId>&bl=<cfb2h>&f.sid=<FdrFJe>&hl=en&_reqid=<seq>&rt=c`
- **Required Headers:** Standard `batchexecute` headers.
- **Verified `f.req` Inner Args:**
  - **Assign / Reassign to Notebook:**
    ```json
    [null,[["bot_id","bot_project_metadata"]],["c_<CHAT_ID>",null,null,null,null,null,null,"notebooks/<NOTEBOOK_UUID>",null,null,null,null,null,[2]]]
    ```
    *(Slot index `7` of the third element holds `"notebooks/<NOTEBOOK_UUID>"`.)*
  - **Remove from Notebook (back to Uncategorized):**
    ```json
    [null,[["bot_id","bot_project_metadata"]],["c_<CHAT_ID>"]]
    ```
- **Response JSON/Array Paths:**
  - `payload[1][0]`: `"c_<chatId>"`
  - `payload[1][1]`: Chat title
  - `payload[1][7]`: `"notebooks/<uuid>"` when assigned to a Notebook, or `null` when removed/uncategorized.
- **Capability Note:** `moveIsOneWay: false` on Gemini.

---

## 6. Delete Native Project / Notebook & Safety Verification

- **Protocol:** `batchexecute` (`rpcids=Nwkn9`)
- **Method:** `POST`
- **URL:** `https://gemini.google.com/_/BardChatUi/data/batchexecute?rpcids=Nwkn9&source-path=%2Fnotebook%2F<uuid>&bl=<cfb2h>&f.sid=<FdrFJe>&hl=en&_reqid=<seq>&rt=c`
- **Verified `f.req` Inner Args:**
  ```json
  ["notebooks/<NOTEBOOK_UUID>"]
  ```
- **Response:** `[]`
- **Verified Destructive Behavior (`deleteDeletesChats: true`):**
  - **Verbatim Dialog Heading:** `Delete notebook everywhere?`
  - **Verbatim Dialog Body:** `This notebook, including all sources and chats, will be permanently deleted from both Gemini and NotebookLM. To save any chats, you can move them first.`
  - **Buttons:** `Delete everywhere` | `Cancel`
  - **Observed Result:** Confirming deletion permanently deleted **both** the Notebook and the `[TEST-EXT]` chat inside it from `MaZiqc` and `GEMINI_WEB_GRAPHQL`.
  - **Adapter Requirement:** `capabilities.deleteDeletesChats = true`.

### Reference Note Only (Do NOT Wire in Adapter)
- `GzXR5e` (delete chat): `["c_<CHAT_ID>"]`
- `qWymEb` (auxiliary call seen alongside chat delete): `["c_<CHAT_ID>",[1,null,0,1]]`
- Neither RPC is wired in `adapters/geminiAdapter.js` (extension does not delete individual user chats).

---

## 7. Unverified Assumptions (Not in `f.req` Capture File)

1. **`MaZiqc` next-page cursor response path:** The `f.req` capture recorded only request bodies, not response bodies. In our earlier 7-chat read-only pass, `data[1]` was `null` because all chats fit on page 1. While `data[1]` is the expected next-page cursor slot in Boq `MaZiqc` responses, its exact index when non-null (string vs. nested array) has **not** yet been verified against a multi-page response body.
2. **`CNgdBe` response tuple → `kHv0Vd` input tuple 1:1 mapping:** `CNgdBe` returned `nb[1]` with 15 elements (`[title, null..., [2,null,null,null,1], null, [emoji, ...]]`), whereas `kHv0Vd`'s captured input tuple had 19 elements (including description/instructions slots `""`, `""`, flags `0, 0, 1`, `[null,null,0,1,0]`, `[2,null,null,null,1]`, and emoji tuple at index 18). Whether `CNgdBe`'s `nb[1]` maps 1:1 to `kHv0Vd`'s input tuple on a real Notebook with custom instructions/sources has **not** been verified yet.

---

## 8. Session / Auth Clarification (`batchexecute` vs `GEMINI_WEB_GRAPHQL`)

| Aspect | `batchexecute` (All Notebook & Chat-Move Ops) | `GEMINI_WEB_GRAPHQL` (`Search chats` only) |
|---|---|---|
| **Method** | `POST` | `GET` |
| **Cookies** | `credentials: "include"` (same-origin Google cookies) | `credentials: "include"` (same-origin Google cookies) |
| **Custom Headers** | `x-same-domain: 1`, `content-type: application/x-www-form-urlencoded;charset=utf-8` | `accept: application/json` (no `x-same-domain`) |
| **`SAPISIDHASH` / `Authorization`** | **Not used** | **Not used** |
| **Page Tokens (`MAIN` world)** | Required: `at` (`WIZ_global_data.SNlM0e`), `f.sid` (`FdrFJe`), `bl` (`cfb2h`) | Not used; requires persisted `query_signature` hash |

---

## 9. SPA Navigation & Sidebar Hook (`observeChanges()`)

All selectors avoid obfuscated/hashed CSS classes and rely on Angular custom element tags, `data-test-id`, `role`, `aria-label`, and `href`:

- **Sidebar Root:** `side-navigation-content` (inside `[aria-label="Side Navigation"]`)
- **Notebooks Section:**
  - Container: `expandable-section[storagekey="notebooks"] #sidenav-section-content-notebooks project-sidenav-list mat-nav-list[role="navigation"][aria-label="Notebooks"]`
  - New notebook button: `gem-nav-list-item[data-test-id="new-notebook-button"] a[href="/notebooks/create"]`
- **Recent Chats Section:**
  - Container: `expandable-section[storagekey="chats"][data-test-id="chats-expandable-section"]`
  - List: `#sidenav-section-content-chats conversations-list[data-test-id="all-conversations"] mat-nav-list[role="navigation"][aria-label="Recent chats"]`
- **Individual Chat Row:**
  - Wrapper: `gem-nav-list-item[data-test-id="conversation"][data-conversation-id="c_<id>"]`
  - Anchor: `a.mat-mdc-list-item.gem-nav-list-item[href="/app/<id>"][aria-label="<title>"]`
  - Title text: `span.title-text`
  - Active chat state on `<a>`: `aria-current="page"` (`is-active`, `mdc-list-item--activated`)
  - Hover menu button: `gem-icon-button[data-test-id="actions-menu-button"]`
