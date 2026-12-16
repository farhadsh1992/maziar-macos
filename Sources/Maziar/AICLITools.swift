import AppKit
import SwiftUI

/// The AI command-line tools Maziar can connect to your own AI accounts: Claude Code (`claude`, your Claude
/// Pro/Max account) and Codex (`codex`, your ChatGPT account). Signing in happens in the CLI itself — Maziar
/// only finds the tool, shows whether it is signed in, and opens Terminal with the right command.
///
/// Numenor uses them for "%%ai:" (Claude Code) and "%%gpt:" (Codex) lines (Numenor Settings → Inline chat): `NumenorServer` passes the paths
/// found here as `NUMENOR_CLAUDE_CLI` / `NUMENOR_CODEX_CLI`, so Numenor uses the same tools this section shows.
enum AICLITool: String, CaseIterable, Identifiable {
    case claude
    case codex

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .claude: return "Claude Code"
        case .codex: return "ChatGPT (Codex CLI)"
        }
    }

    var accountNote: String {
        switch self {
        case .claude: return "Uses your Claude account (Pro or Max) — no API key."
        case .codex: return "Uses your ChatGPT account (Plus, Pro or Team) — no API key."
        }
    }

    var icon: String {
        switch self {
        case .claude: return "sparkle"
        case .codex: return "bubble.left.and.bubble.right"
        }
    }

    var binary: String { rawValue }

    var installCommand: String {
        switch self {
        case .claude: return "curl -fsSL https://claude.ai/install.sh | bash"
        case .codex: return "npm install -g @openai/codex"
        }
    }

    var loginCommand: String {
        switch self {
        case .claude: return "claude auth login"
        case .codex: return "codex login"
        }
    }

    var logoutCommand: String {
        switch self {
        case .claude: return "claude auth logout"
        case .codex: return "codex logout"
        }
    }

    var statusArguments: [String] {
        switch self {
        case .claude: return ["auth", "status"]
        case .codex: return ["login", "status"]
        }
    }

    var environmentKey: String {
        switch self {
        case .claude: return "NUMENOR_CLAUDE_CLI"
        case .codex: return "NUMENOR_CODEX_CLI"
        }
    }

    /// Where the tool is installed, or nil. GUI apps don't get Terminal's PATH, so this checks the usual
    /// install folders first, then asks the login shell. Blocking — call off the main thread.
    func resolvePath() -> String? {
        let home = NSHomeDirectory()
        let candidates: [String]
        switch self {
        case .claude:
            candidates = ["\(home)/.local/bin/claude", "/opt/homebrew/bin/claude", "/usr/local/bin/claude", "\(home)/.claude/local/claude"]
        case .codex:
            candidates = ["/opt/homebrew/bin/codex", "/usr/local/bin/codex", "\(home)/.local/bin/codex", "\(home)/.npm-global/bin/codex"]
        }
        for path in candidates where FileManager.default.isExecutableFile(atPath: path) { return path }
        let output = AICLITool.run(loginShell, ["-l", "-c", "command -v \(binary)"])?.output ?? ""
        let path = output.split(separator: "\n").last.map(String.init)?.trimmingCharacters(in: .whitespaces) ?? ""
        return path.hasPrefix("/") && FileManager.default.isExecutableFile(atPath: path) ? path : nil
    }

    private var loginShell: String {
        let shell = ProcessInfo.processInfo.environment["SHELL"] ?? "/bin/zsh"
        return FileManager.default.isExecutableFile(atPath: shell) ? shell : "/bin/zsh"
    }

    /// Runs a command and returns its exit code and combined output (nil if it couldn't start). Blocking.
    static func run(_ executable: String, _ arguments: [String], timeout: TimeInterval = 20) -> (code: Int32, output: String)? {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: executable)
        process.arguments = arguments
        var env = ProcessInfo.processInfo.environment
        // Codex is a Node script: make sure `node` (Homebrew or the tool's own folder) is on PATH.
        let folder = URL(fileURLWithPath: executable).deletingLastPathComponent().path
        env["PATH"] = ([folder, "/opt/homebrew/bin", "/usr/local/bin", "\(NSHomeDirectory())/.local/bin"] + [env["PATH"] ?? "/usr/bin:/bin"]).joined(separator: ":")
        process.environment = env
        let pipe = Pipe()
        process.standardOutput = pipe
        process.standardError = pipe
        process.standardInput = FileHandle.nullDevice
        do { try process.run() } catch { return nil }
        let deadline = DispatchTime.now() + timeout
        DispatchQueue.global().asyncAfter(deadline: deadline) { if process.isRunning { process.terminate() } }
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return (process.terminationStatus, String(data: data, encoding: .utf8) ?? "")
    }

    /// Opens Terminal running `command` in the user's login shell (via a .command file, so no Automation
    /// permission is needed). The window stays open afterwards so the user can read the result.
    static func openInTerminal(_ command: String, title: String) {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("maziar-cli", isDirectory: true)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let file = folder.appendingPathComponent("\(UUID().uuidString).command")
        let script = """
        #!/bin/zsh -l
        clear
        echo "Maziar — \(title)"
        echo "$ \(command)"
        echo
        \(command)
        echo
        echo "Done. Go back to Maziar and press “Check Again”. You can close this window."
        rm -f "$0"
        """
        do {
            try script.write(to: file, atomically: true, encoding: .utf8)
            try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: file.path)
            NSWorkspace.shared.open(file)
        } catch {
            NSSound.beep()
        }
    }
}

struct AICLIToolStatus: Equatable {
    var path: String?
    var signedIn = false
    var detail = ""
}

/// Looks up each tool's install path and sign-in status (in the background).
@MainActor
final class AICLIToolsModel: ObservableObject {
    static let shared = AICLIToolsModel()
    @Published private(set) var statuses: [AICLITool: AICLIToolStatus] = [:]
    @Published private(set) var checking = false

    func refresh() {
        guard !checking else { return }
        checking = true
        Task {
            let results = await Task.detached(priority: .userInitiated) {
                Dictionary(uniqueKeysWithValues: AICLITool.allCases.map { ($0, Self.check($0)) })
            }.value
            statuses = results
            checking = false
        }
    }

    nonisolated private static func check(_ tool: AICLITool) -> AICLIToolStatus {
        guard let path = tool.resolvePath() else {
            return AICLIToolStatus(path: nil, signedIn: false, detail: "Not installed on this Mac.")
        }
        guard let result = AICLITool.run(path, tool.statusArguments) else {
            return AICLIToolStatus(path: path, signedIn: false, detail: "Couldn't run \(tool.binary).")
        }
        switch tool {
        case .claude:
            // `claude auth status` prints JSON: {"loggedIn": true, "email": …, "authMethod": …}
            if let start = result.output.firstIndex(of: "{"),
               let data = String(result.output[start...]).data(using: .utf8),
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                let signedIn = json["loggedIn"] as? Bool ?? false
                let email = json["email"] as? String
                return AICLIToolStatus(path: path, signedIn: signedIn,
                                       detail: signedIn ? "Signed in\(email.map { " as \($0)" } ?? "")." : "Not signed in.")
            }
            return AICLIToolStatus(path: path, signedIn: false, detail: "Not signed in.")
        case .codex:
            let text = result.output.trimmingCharacters(in: .whitespacesAndNewlines)
            let signedIn = result.code == 0 && text.range(of: "logged in", options: .caseInsensitive) != nil
                && text.range(of: "not logged in", options: .caseInsensitive) == nil
            return AICLIToolStatus(path: path, signedIn: signedIn,
                                   detail: signedIn ? (text.split(separator: "\n").first.map { "\($0)." } ?? "Signed in.") : "Not signed in.")
        }
    }

    /// Paths for Numenor's environment (`NUMENOR_CLAUDE_CLI` / `NUMENOR_CODEX_CLI`). Blocking.
    nonisolated static func environment() -> [String: String] {
        var env: [String: String] = [:]
        for tool in AICLITool.allCases {
            if let path = tool.resolvePath() { env[tool.environmentKey] = path }
        }
        return env
    }
}

/// Settings → Accounts → "AI Command-Line Tools".
struct AICLIToolsSection: View {
    @ObservedObject private var model = AICLIToolsModel.shared

    var body: some View {
        Section {
            ForEach(AICLITool.allCases) { tool in
                row(tool)
            }
            HStack {
                Spacer()
                if model.checking { ProgressView().controlSize(.small) }
                Button("Check Again") { model.refresh() }
                    .disabled(model.checking)
            }
        } header: {
            Text("AI Command-Line Tools")
        } footer: {
            Text("Connect your own Claude or ChatGPT account through its command-line tool. In Numenor, \"%%ai:\" lines are then answered by Claude Code (the agent) and \"%%gpt:\" lines by Codex; \"%%?:\" uses the chatbot from Numenor's AI & Models (Numenor Settings → Comments changes these commands). Sign In opens Terminal; finish signing in in your browser, then press Check Again.")
                .font(.caption)
        }
        .onAppear { if model.statuses.isEmpty { model.refresh() } }
    }

    @ViewBuilder
    private func row(_ tool: AICLITool) -> some View {
        let status = model.statuses[tool]
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Image(systemName: tool.icon).frame(width: 20)
                VStack(alignment: .leading, spacing: 2) {
                    Text(tool.displayName)
                    Text(tool.accountNote).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if let status {
                    Label(status.detail, systemImage: status.signedIn ? "checkmark.circle.fill" : (status.path == nil ? "xmark.circle" : "exclamationmark.circle"))
                        .labelStyle(.titleAndIcon)
                        .font(.caption)
                        .foregroundStyle(status.signedIn ? .green : .secondary)
                        .lineLimit(1)
                }
            }
            HStack {
                if let path = status?.path {
                    Text(path).font(.caption.monospaced()).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
                }
                Spacer()
                if status != nil && status?.path == nil {
                    Button("Install…") { AICLITool.openInTerminal(tool.installCommand, title: "Install \(tool.displayName)") }
                }
                if status?.path != nil {
                    if status?.signedIn == true {
                        Button("Sign Out…") { AICLITool.openInTerminal(tool.logoutCommand, title: "Sign out of \(tool.displayName)") }
                    } else {
                        Button("Sign In…") { AICLITool.openInTerminal(tool.loginCommand, title: "Sign in to \(tool.displayName)") }
                    }
                }
            }
        }
        .padding(.vertical, 2)
    }
}
