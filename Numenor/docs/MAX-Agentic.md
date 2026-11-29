# Connect Numenor and Maziar to MAX Agentic

The two MCP servers use standard JSON-RPC over stdio. MAX Agentic launches one subprocess per integration. Numenor serves the bridge through its local backend. Maziar serves the bridge through a private Unix socket while the desktop app is running.

## On the same Mac

1. Open both updated apps. In **Numenor Settings → MCP access**, make the projects available for client grants. Set your owner passphrase. A project's **Tasks** panel lets you choose its IANA time zone, which defaults to `Europe/Lisbon`.
2. Add two stdio servers in the MAX Agentic MCP settings and connect. Here is a standard configuration using Homebrew Node. Replace the checkout and home-directory paths with the absolute paths on your Mac. For an app bundle, the launcher is also under `Maziar.app/Contents/Resources/Numenor/scripts`.

```json
{
  "mcpServers": {
    "numenor": {
      "command": "/opt/homebrew/bin/node",
      "args": [
        "/absolute/path/to/maziar/Numenor/scripts/max-agentic.mjs",
        "numenor",
        "--url",
        "http://127.0.0.1:8787",
        "--client-name",
        "MAX Agentic",
        "--client-key-file",
        "/Users/yourname/Library/Application Support/Maziar/MAXAgentic/clients/numenor-max-agentic.key"
      ]
    },
    "maziar": {
      "command": "/opt/homebrew/bin/node",
      "args": [
        "/absolute/path/to/maziar/Numenor/scripts/max-agentic.mjs",
        "maziar",
        "--client-name",
        "MAX Agentic",
        "--client-key-file",
        "/Users/yourname/Library/Application Support/Maziar/MAXAgentic/clients/maziar-max-agentic.key"
      ]
    }
  }
}
```

3. Each host shows an access request on first connection. Match the client name and fingerprint with the MCP launcher's initialization instructions. In **Numenor Settings → MCP access**, select the projects this client can read and whether it can prepare proposals. In **Maziar Settings → MCP**, select Library papers, collections, and Project Manager records. Approve the selected permissions or deny the request. Collection grants include papers added to the collection later.

A saved decision applies on reconnect. Both Settings panels let you deny an approved client or switch off MCP for every client of that app. Denial takes effect on the next tool call. Numenor also invalidates that client's pending proposals when permissions change. With MCP off, existing permissions are kept and no new requests are registered.

Client names are display labels. The fingerprint comes from a local private key. The launcher requires a distinct `--client-key-file /absolute/path/to/client.key` for each client connection, even when display names match. Reuse that path on reconnect. The launcher creates it on first use.

If the MCP settings use a form, choose **stdio** and put the executable and arguments in their separate fields. Use the Numenor server address shown by the running app if it is using a port other than 8787. The default Numenor state directory is `~/Library/Application Support/Maziar/Numenor`. The default Maziar socket is `~/Library/Application Support/Maziar/MAXAgentic/library.sock`. The launcher supports `--state-dir` and `--socket` for alternate locations.

To launch the updated desktop app directly from this checkout, run `swift run Maziar` from the repository root. Select **Numenor** inside Maziar to start the embedded editor. For a packaged build, use `./build_app.sh release` and open `dist/Maziar.app`.

To start Numenor standalone from the repository, use the following. If you already have a standalone installation, point `NUMENOR_STATE_DIR` and `NUMENOR_DATA_DIR` at the directories it uses.

```sh
cd Numenor
npm ci
npm run build
NUMENOR_HOST=127.0.0.1 NUMENOR_STATE_DIR="$PWD/data" npm start
```

Pass `--state-dir /absolute/path/to/Numenor/data` in the standalone Numenor launcher configuration. To check tool discovery directly, run the launcher from the checkout with two JSON-RPC messages:

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"cli","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' \
  | node Numenor/scripts/max-agentic.mjs maziar --client-name "Local CLI" \
      --client-key-file "$HOME/Library/Application Support/Maziar/MAXAgentic/clients/maziar-cli.key"
```

## MAX Agentic on a separate server

Use SSH stdio on your private network. Run the launchers on the Mac that runs Numenor and Maziar. Use a separate key for each service and restrict each authorized key on the Mac to its one launcher command. For example, the two Mac-side `authorized_keys` entries look like this, with your actual public keys and launcher path:

```text
restrict,command="/opt/homebrew/bin/node '/absolute/path/to/Numenor/scripts/max-agentic.mjs' numenor --url http://127.0.0.1:8787 --client-name MAX-Agentic --client-key-file /absolute/path/numenor-max.key" ssh-ed25519 NUMENOR_PUBLIC_KEY
restrict,command="/opt/homebrew/bin/node '/absolute/path/to/Numenor/scripts/max-agentic.mjs' maziar --client-name MAX-Agentic --client-key-file /absolute/path/maziar-max.key" ssh-ed25519 MAZIAR_PUBLIC_KEY
```

Use the Mac account that runs the apps. Keep SSH reachable through your private network. Verify and add the Mac's SSH host key to the MAX Agentic server's known_hosts before connecting. Configure each stdio server on MAX Agentic with `/usr/bin/ssh` as the command and these arguments, using the matching key:

```json
["-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes", "-o", "IdentitiesOnly=yes", "-i", "/absolute/path/to/service-key", "mac-user@mac-private-host"]
```

The forced command starts the MCP server without an interactive shell. Keep owner approval in the local Numenor editor. The MCP credentials authorize tools and proposals, and the owner passphrase authorizes decisions. Run an untrusted local MCP client under appropriate OS isolation. Same-user processes have the user's normal filesystem permissions.

## Tools and results

| Tool | Input | Result |
| --- | --- | --- |
| `numenor_list_projects` | Empty object | Shared IDs, names, tags and editor paths |
| `numenor_project` | `projectId` | Project, task records, file writing statuses, timezone, overdue work and blockers |
| `numenor_search_project` | `projectId`, `query` | Matching tasks and bounded text excerpts with file paths and line numbers |
| `numenor_propose` | `projectId`, unique `requestId`, and `projectFields` or `changes` and/or `plan` | Exact preview and its ID, status and review version |
| `numenor_proposal_status` | `projectId`, `proposalId` | Preview, decision, approver and affected records |
| `maziar_list_projects` | Empty object | Permitted Maziar Project Manager records |
| `maziar_project` | `projectId` | Permitted native project, tasks, due dates, notes and subtasks |
| `maziar_search_papers` | `query`, optional `includePdfText` | Shared metadata, note matches, matching PDF pages, and truncation status |
| `maziar_paper` | `paperId` | Metadata, abstract and page count |
| `maziar_pdf_pages` | `paperId`, `startPage`, optional `endPage` | Extracted text or `no_extractable_text` for each requested page |
| `maziar_notes` | `paperId`, optional `startPage` and `endPage` | Notes with stable IDs and PDF annotations with page references. The default annotation range is the first 20 pages. |

A Numenor task proposal supplies a list of changes under `changes`. Each change has `fields` and an optional `taskId`. Omit `taskId` to create a task and provide its title. Task fields are `title`, `description`, `status`, `priority`, `dueDate` (calendar date or null), `effortMinutes`, `dependsOn` (task IDs in the same project), and `source`. For a research task, put the Maziar paper ID, note or annotation ID, and available page number in `source`. Reuse the original `requestId` on retries. To update a project name or tags, use a separate proposal with `projectFields: { "name": "…", "tags": ["…"] }`. Creating a project starts in Numenor; grant it after creation.

A plan uses `plan: { "startDate": "2026-11-30", "days": 7, "workingHours": [{ "date": "2026-11-30", "start": "09:00", "end": "12:00" }] }`. Use 1 or 7 days and supply each available interval. Open **Tasks** to review the draft and edit the working hours or proposed tasks before approving. A revision changes the preview version. Approval saves supported task changes and records the reviewed plan. It does not change task due dates unless the approved task fields include those changes.

## Current model limits

- Numenor's task records and review history live in its per-installation state, keyed by project ID. The project editor's **Tasks** panel uses that same data. Its existing file-based writing statuses remain visible separately.
- Numenor has no milestone model or calendar for saved work blocks. Work times remain an editable draft with assumptions and conflicts. Project names and tags, task deadlines, estimates, and dependencies can be saved. Maziar’s native Project Manager and calendar use their own tasks. They are available through the separate Maziar read permissions.
- Maziar reads the reference Library and its PDFKit text layer. PDF search is bounded and does not OCR image-only pages. Companion notes do not have a structured page field. Annotations contain page numbers, and paper and note IDs identify the records in the Library. Maziar does not expose external record deep links.
- MAX Agentic's client source was unavailable. The configuration uses the standard stdio subprocess interface. MAX Agentic and the remote SSH configuration require verification in the actual deployment.

Run the Numenor approval and access regression test from the checkout root with `node --test Numenor/apps/backend/test/agentic.test.js`.
