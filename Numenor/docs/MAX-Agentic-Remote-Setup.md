# Connect MAX Agentic on a server to Numenor and Maziar on a Mac

MAX Agentic runs on your server and starts two MCP connections over SSH. Each SSH connection launches a script on the Mac. The script calls Numenor’s localhost backend or Maziar’s private Unix socket. Keep both apps running on the Mac while using them remotely. This setup uses your private network and works independently of Numenor’s ngrok project-sharing links.

```text
MAX Agentic on server → SSH over private network → launcher on Mac
                                                   ├─ Numenor localhost API
                                                   └─ Maziar Library / Project Manager socket
```

MAX Agentic needs an MCP client that can launch **stdio** subprocesses, including `/usr/bin/ssh`. If its configuration accepts only an HTTP URL, this setup requires stdio support in the client. See the [MCP stdio specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports#stdio).

## 1. Prepare the Mac

1. Open a build of Maziar that includes **Settings → MCP**. Open Numenor and check that its **Settings → MCP access** panel exists. Keep both apps open.
2. Enable **Remote Login** in macOS under **System Settings → General → Sharing**. Allow the Mac account that runs the apps. Use a private LAN or VPN address reachable from the server. [Apple Remote Login setup](https://support.apple.com/guide/mac-help/allow-a-remote-computer-to-access-your-mac-mchlp1066/mac)
3. Find Node with `command -v node`. The examples use `/opt/homebrew/bin/node` and a Mac account called `macuser`. Replace both with your actual values.
4. On the Mac, put both launcher files in the same directory. An updated checkout already has them under `Numenor/scripts/`. A packaged Maziar build also includes them under `Maziar.app/Contents/Resources/Numenor/scripts/`. To download copies, open the GitHub files and use **Raw** to save them. [max-agentic.mjs](https://github.com/farhadsh1992/numenor/blob/82ad75300f96a5f9f4bc02a66bc4762fedaf87e9/scripts/max-agentic.mjs) · [agentic-tools.mjs](https://github.com/farhadsh1992/numenor/blob/82ad75300f96a5f9f4bc02a66bc4762fedaf87e9/scripts/agentic-tools.mjs)

The examples below use `/Users/macuser/mcp/` for the launcher files. Run these checks on the Mac:

```sh
curl -fsS http://127.0.0.1:8787/api/health
test -S "$HOME/Library/Application Support/Maziar/MAXAgentic/library.sock" &&
  printf '%s\n' 'Maziar socket exists'
```

Numenor should return `{"ok":true}`. If it uses a different local port, update the URL in the checks and in the forced command below. For a standalone Numenor installation with a custom state directory, add `--state-dir /absolute/path/to/state` to that command. For a custom Maziar socket, add `--socket /absolute/path/to/library.sock`.

## 2. Create two SSH keys on the MAX Agentic server

Run these commands as the account that actually runs MAX Agentic. For a container deployment, make the SSH binary, keys, and known-hosts file available inside the container under the paths configured in the next sections.

```sh
mkdir -p "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
ssh-keygen -t ed25519 -f "$HOME/.ssh/numenor-mcp" -C "MAX Agentic Numenor"
ssh-keygen -t ed25519 -f "$HOME/.ssh/maziar-mcp" -C "MAX Agentic Maziar"
```

For unattended startup, make the keys available to the service’s SSH agent or use dedicated service keys protected by filesystem permissions. Keep the private files on the server. Transfer only the two `.pub` file contents to the Mac.

## 3. Register restricted commands on the Mac

Add the following two lines to `~/.ssh/authorized_keys` **on the Mac**, under the account running the apps. Replace each placeholder with the matching public-key data from the server’s `.pub` file. Keep each entry on one line, and preserve any other entries already in the file.

```text
restrict,command="/opt/homebrew/bin/node '/Users/macuser/mcp/max-agentic.mjs' numenor --url http://127.0.0.1:8787 --client-name 'MAX Agentic' --client-key-file '/Users/macuser/.ssh/numenor-mcp-client.key'" ssh-ed25519 NUMENOR_PUBLIC_KEY_DATA
restrict,command="/opt/homebrew/bin/node '/Users/macuser/mcp/max-agentic.mjs' maziar --client-name 'MAX Agentic' --client-key-file '/Users/macuser/.ssh/maziar-mcp-client.key'" ssh-ed25519 MAZIAR_PUBLIC_KEY_DATA
```

On the Mac, set `chmod 700 ~/.ssh` and `chmod 600 ~/.ssh/authorized_keys`. OpenSSH’s `restrict` and `command=` options bind each key to its launcher and disable forwarding and interactive terminal allocation. The separate `--client-key-file` paths are **MCP identity files on the Mac**. The launcher creates them automatically. Keep the paths and files stable so each app remembers its approval. [OpenSSH authorized_keys format](https://man.openbsd.org/sshd.8#AUTHORIZED_KEYS_FILE_FORMAT)

Verify the Mac’s host key before adding it to the server’s known-hosts file. On the Mac, `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` prints the fingerprint and `cat /etc/ssh/ssh_host_ed25519_key.pub` prints the public host key. Transfer that public key using a trusted channel. In the server account’s `~/.ssh/known_hosts`, add a line with the exact Mac hostname or private IP used below, followed by the key type and key data. For example:

```text
mac-private-host ssh-ed25519 MAC_HOST_PUBLIC_KEY_DATA
```

## 4. Configure MAX Agentic

Add two **stdio** connections. If MAX Agentic accepts standard `mcpServers` JSON, use the example below. If it has a form, use each `command` and `args` array as the executable and separate arguments. Replace `/home/maxagentic` and `macuser@mac-private-host` with your service account’s actual key paths and Mac address.

```json
{
  "mcpServers": {
    "numenor": {
      "command": "/usr/bin/ssh",
      "args": [
        "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
        "-o", "IdentitiesOnly=yes", "-i", "/home/maxagentic/.ssh/numenor-mcp",
        "macuser@mac-private-host"
      ]
    },
    "maziar": {
      "command": "/usr/bin/ssh",
      "args": [
        "-T", "-o", "BatchMode=yes", "-o", "StrictHostKeyChecking=yes",
        "-o", "IdentitiesOnly=yes", "-i", "/home/maxagentic/.ssh/maziar-mcp",
        "macuser@mac-private-host"
      ]
    }
  }
}
```

SSH starts the matching launcher through the key’s forced command and carries MCP messages over standard input and output.

## 5. Approve and verify access

1. Connect both entries in MAX Agentic. The apps on the Mac should each display an MCP access request. Match the client name and fingerprint with the connection’s initialization message.
2. In **Numenor → Settings → MCP access**, set the owner passphrase if prompted, make the intended projects available to MCP, then approve MAX Agentic for those projects. Enable proposal preparation only if you want it. Applying a proposal still requires owner approval under **Tasks**.
3. In **Maziar → Settings → MCP**, approve the requested Library papers, collections, and Project Manager records.
4. Reconnect or retry the client test. In MAX Agentic, run `numenor_list_projects`, `maziar_list_projects`, or `maziar_search_papers` with a known title. Confirm you only see records you granted. Discovering tool names can succeed before the host grants access, so verify with a read call.

For an independent SSH smoke test, run this on the MAX Agentic server with the same key and host used in its configuration. A successful response includes the server name and connection instructions, then a project list after approval. For Maziar, use the Maziar SSH key and change the tool name to `maziar_list_projects`.

```sh
printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"MAX Agentic","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"numenor_list_projects","arguments":{}}}' \
  | /usr/bin/ssh -T -o BatchMode=yes -o StrictHostKeyChecking=yes \
      -o IdentitiesOnly=yes -i "$HOME/.ssh/numenor-mcp" macuser@mac-private-host
```

## Troubleshooting

| Symptom | Check |
| --- | --- |
| SSH times out or is refused | Mac is awake, Remote Login is on, and the server can reach the Mac on the private network. |
| Host-key verification fails | Verify the Mac’s host key and check the server account’s known-hosts entry. |
| `Permission denied (publickey)` | Check the Mac username, that the correct public key is in that account’s `authorized_keys`, and that MAX Agentic can read the matching private key. |
| Launcher or module is missing | Check the forced command’s Mac-side Node and launcher paths. Keep both `.mjs` files in the same directory. |
| Tools appear but reads are blocked | Approve the matching fingerprint, select specific records, and check the host app’s MCP master switch. |
| The launcher cannot reach Numenor | Check the Mac’s loopback port and state directory. |
| The launcher cannot reach Maziar | Open Maziar under the SSH account and check **Settings → MCP** for the local connection status. |

To revoke access, deny the client or turn off MCP in the relevant app. To remove the SSH credential as well, remove its restricted line from the Mac’s `authorized_keys`. See the [full MCP tool and setup reference](MAX-Agentic.md).
