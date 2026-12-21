import Foundation
import AppKit
import Darwin
import CryptoKit

/// Runs Numenor — Maziar's second LaTeX editor, a Node.js app (React frontend, Fastify backend) based on
/// Numenor — as a local server so Maziar can embed its web UI.
///
/// Numenor's source ships with Maziar: it lives in the maziar repo's `Numenor/` folder (also published on
/// its own as github.com/farhadsh1992/numenor), and `build_app.sh` copies it into the app bundle's
/// Resources. Node code can't be linked into a Swift binary, so Maziar manages it as a child process:
///   1. **Set up** — copy the bundled source into `~/Library/Application Support/Maziar/Numenor/app`,
///      `npm install` (only when `package-lock.json` changed) and `npm run build`. This re-runs by itself
///      whenever the bundled source differs from what was set up last (tracked by a digest marker), so a
///      new Maziar build brings its Numenor changes along without any download.
///   2. **Start** — `node apps/backend/src/index.js` on a free localhost port; that one process serves both
///      the UI and the API. Maziar's settings go in through the environment (`NUMENOR_*`).
///   3. **Stop** — when the app quits (or from the page's toolbar).
///
/// Projects live in `…/Maziar/Numenor/data` (`NUMENOR_DATA_DIR`), outside the code folder, so re-setting up
/// never touches them. When Google Drive sync is on, `DriveNumenorSync` keeps them in step with the other Mac.
/// Installs from the OpenPrism days (`…/Maziar/OpenPrism`) are moved over on first use.
@MainActor
final class NumenorServer: ObservableObject {
    static let shared = NumenorServer()

    enum State: Equatable {
        case notInstalled
        /// Setting up — the string is the current step, shown above the log.
        case working(String)
        case stopped
        case starting
        case running(URL)
        case failed(String)
    }

    @Published private(set) var state: State = .notInstalled
    /// Output of the setup steps and of the server itself (last ~30 000 characters).
    @Published private(set) var log = ""

    /// Public share link state, as reported by Numenor (`/api/share/status`). Sharing is started from a
    /// project's Collab tab ("Share this project"); Maziar shows it and can stop it.
    struct Share: Equatable {
        var active = false
        var url = ""
        var provider = ""
    }
    @Published private(set) var share = Share()
    private var shareTimer: Timer?

    private var process: Process?
    private var stopRequested = false
    private var starting = false

    private var baseDirectory: URL { DriveNumenorSync.baseDirectory }
    private var appDirectory: URL { baseDirectory.appendingPathComponent("app", isDirectory: true) }
    var dataDirectory: URL { DriveNumenorSync.dataDirectory }
    private var pidFile: URL { baseDirectory.appendingPathComponent("server.pid") }
    private var sourceMarker: URL { appDirectory.appendingPathComponent(".maziar-source") }
    private var lockMarker: URL { appDirectory.appendingPathComponent(".maziar-lock") }

    /// Numenor's source as shipped with this Maziar: in the .app's Resources, or — when running a debug build
    /// straight from the checkout — the repo's own `Numenor/` folder.
    static var bundledSource: URL? {
        let fm = FileManager.default
        if let resources = Bundle.main.resourceURL?.appendingPathComponent("Numenor", isDirectory: true),
           fm.fileExists(atPath: resources.appendingPathComponent("package.json").path) {
            return resources
        }
        let checkout = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("Numenor", isDirectory: true)
        return fm.fileExists(atPath: checkout.appendingPathComponent("package.json").path) ? checkout : nil
    }

    /// The `MaziarSpell` helper next to Maziar's own executable (in the .app or in `.build/<config>`).
    static var spellHelperURL: URL? {
        guard let dir = Bundle.main.executableURL?.deletingLastPathComponent() else { return nil }
        let url = dir.appendingPathComponent("MaziarSpell")
        return FileManager.default.isExecutableFile(atPath: url.path) ? url : nil
    }

    /// A server left over from an earlier Maziar run. If Maziar is force-quit or crashes, its child process
    /// isn't stopped with it — without this, every relaunch would add another server on another port.
    /// The pid is recorded at launch; before starting a new server, one still alive under that pid (and
    /// really running Numenor's backend, not an unrelated process that reused the number) is stopped.
    private func stopStaleServer() {
        Self.stopServer(recordedIn: pidFile)
    }

    /// Stops the backend whose pid is recorded in `file` (if it's still alive and really is the editor's
    /// backend, not an unrelated process that reused the number), then removes the file.
    nonisolated private static func stopServer(recordedIn file: URL) {
        defer { try? FileManager.default.removeItem(at: file) }
        guard let text = try? String(contentsOf: file, encoding: .utf8),
              let pid = Int32(text.trimmingCharacters(in: .whitespacesAndNewlines)),
              pid > 1, kill(pid, 0) == 0 else { return }
        let ps = Process()
        ps.executableURL = URL(fileURLWithPath: "/bin/ps")
        ps.arguments = ["-p", String(pid), "-o", "command="]
        let pipe = Pipe()
        ps.standardOutput = pipe
        ps.standardError = FileHandle.nullDevice
        guard (try? ps.run()) != nil else { return }
        ps.waitUntilExit()
        let command = String(data: pipe.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? ""
        guard command.contains("apps/backend/src/index.js") else { return }
        kill(pid, SIGTERM)
        // Give it a moment to exit so nothing writes into the old folder while it's being moved.
        for _ in 0..<20 where kill(pid, 0) == 0 { usleep(100_000) }
    }

    var isInstalled: Bool {
        let fm = FileManager.default
        return fm.fileExists(atPath: appDirectory.appendingPathComponent("apps/frontend/dist/index.html").path)
            && fm.fileExists(atPath: appDirectory.appendingPathComponent("node_modules").path)
    }

    private init() {
        state = isInstalled ? .stopped : .notInstalled
        NotificationCenter.default.addObserver(
            forName: NSApplication.willTerminateNotification, object: nil, queue: .main
        ) { _ in
            MainActor.assumeIsolated { NumenorServer.shared.terminateProcess() }
        }
    }

    // MARK: - Moving over from Numenor

    /// Where the editor lived when it was still OpenPrism (cloned from upstream and patched).
    nonisolated static var legacyDirectory: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Maziar/OpenPrism", isDirectory: true)
    }

    /// One-time move from `…/Maziar/OpenPrism` into `base`: any server still running from there is stopped,
    /// the projects and sync backups are kept, the already downloaded node_modules are reused (saves a long first `npm install`), and the old
    /// checkout is removed. Runs from `DriveNumenorSync.baseDirectory`, i.e. before anything — the server or
    /// Google Drive sync — touches the new folder.
    nonisolated static func migrateLegacyFolder(into base: URL) {
        let fm = FileManager.default
        let legacy = legacyDirectory
        // Never "migrate" the new folder into itself.
        guard fm.fileExists(atPath: legacy.path), legacy.standardizedFileURL != base.standardizedFileURL else { return }
        // A server still running from the old checkout (e.g. after a force-quit) would keep writing there.
        stopServer(recordedIn: legacy.appendingPathComponent("server.pid"))
        try? fm.createDirectory(at: base, withIntermediateDirectories: true)
        for name in ["data", "sync-backups"] {
            let from = legacy.appendingPathComponent(name)
            let to = base.appendingPathComponent(name)
            if fm.fileExists(atPath: from.path), !fm.fileExists(atPath: to.path) { try? fm.moveItem(at: from, to: to) }
        }
        let oldModules = legacy.appendingPathComponent("repo/node_modules")
        let newModules = base.appendingPathComponent("app/node_modules")
        if fm.fileExists(atPath: oldModules.path), !fm.fileExists(atPath: newModules.path) {
            try? fm.createDirectory(at: newModules.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? fm.moveItem(at: oldModules, to: newModules)
        }
        // Only remove the old folder once the projects are safely in the new place.
        guard !fm.fileExists(atPath: legacy.appendingPathComponent("data").path) else { return }
        try? fm.removeItem(at: legacy.appendingPathComponent("repo"))
        if (try? fm.contentsOfDirectory(atPath: legacy.path))?.allSatisfy({ $0 == ".DS_Store" }) ?? false {
            try? fm.removeItem(at: legacy)
        }
    }

    // MARK: - Public actions

    /// Starts the server if Numenor is set up and nothing is running or starting yet.
    func startIfNeeded() {
        guard isInstalled else {
            // Packages already downloaded (an earlier install, or one moved over from OpenPrism): just finish
            // setting up instead of asking. A brand-new install waits for the "Set Up Numenor" button.
            if FileManager.default.fileExists(atPath: appDirectory.appendingPathComponent("node_modules").path), !isWorking {
                install()
            } else if !isWorking {
                state = .notInstalled
            }
            return
        }
        switch state {
        case .stopped, .failed: start()
        default: break
        }
    }

    func start() {
        guard !starting, process == nil else { return }
        guard isInstalled else { state = .notInstalled; return }
        starting = true
        state = .starting
        Task {
            defer { starting = false }
            await launch()
        }
    }

    func stop() {
        terminateProcess()
        if isInstalled { state = .stopped }
    }

    func restart() {
        terminateProcess()
        starting = false
        start()
    }

    /// First-time setup: copy the bundled source, install dependencies and build the UI, then start.
    func install() {
        guard !isWorking else { return }
        Task {
            log = ""
            do {
                try await setUpIfNeeded(force: false)
                state = .stopped
                start()
            } catch {
                state = .failed(error.localizedDescription)
            }
        }
    }

    /// Sets Numenor up again from the bundled source (fresh copy, dependencies checked, rebuilt), then restarts.
    func rebuild() {
        guard !isWorking else { return }
        terminateProcess()
        Task {
            log = ""
            do {
                try await setUpIfNeeded(force: true)
                state = .stopped
                start()
            } catch {
                state = .failed(error.localizedDescription)
            }
        }
    }

    private var isWorking: Bool {
        if case .working = state { return true }
        return false
    }

    // MARK: - Projects folder

    /// The secret invite links are signed with, kept in `…/Maziar/Numenor/collab-secret` (owner-only). Picks up
    /// the one Numenor created in the projects folder before, so existing invites stay valid.
    private func collabSecret() -> String? {
        let fm = FileManager.default
        let file = baseDirectory.appendingPathComponent("collab-secret")
        if let existing = try? String(contentsOf: file, encoding: .utf8).trimmingCharacters(in: .whitespacesAndNewlines), existing.count >= 32 {
            return existing
        }
        let legacy = dataDirectory.appendingPathComponent(".numenor-collab-secret")
        var secret = (try? String(contentsOf: legacy, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if secret.count < 32 {
            var bytes = [UInt8](repeating: 0, count: 32)
            guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { return nil }
            secret = bytes.map { String(format: "%02x", $0) }.joined()
        }
        try? fm.createDirectory(at: baseDirectory, withIntermediateDirectories: true)
        guard fm.createFile(atPath: file.path, contents: Data(secret.utf8), attributes: [.posixPermissions: 0o600]) else { return nil }
        try? fm.removeItem(at: legacy)
        return secret
    }

    /// Moves every project (and Numenor's per-folder files: added-folder list, invite secret) into `target`,
    /// then restarts Numenor there. Nothing is overwritten: if `target` already holds an item with the same
    /// name, the move stops before touching anything. Moving across disks (e.g. into Google Drive) copies
    /// first and removes the original only after the copy succeeded.
    func moveProjectsFolder(to target: URL) {
        guard !isWorking else { return }
        let source = dataDirectory.standardizedFileURL
        let destination = target.standardizedFileURL
        guard destination.path != source.path else { return }
        if destination.path.hasPrefix(source.path + "/") {
            state = .failed("The new projects folder can\u{2019}t be inside the current one.")
            return
        }
        terminateProcess()
        state = .working("Moving projects to \(destination.path)\u{2026}")
        Task {
            var moved: [(from: URL, to: URL)] = []
            do {
                let fm = FileManager.default
                try fm.createDirectory(at: destination, withIntermediateDirectories: true)
                // The invite secret stays behind on this Mac (see collabSecret()).
                _ = collabSecret()
                let items = (try? fm.contentsOfDirectory(atPath: source.path))?.filter { $0 != ".DS_Store" && $0 != ".numenor-collab-secret" } ?? []
                let clashes = items.filter { fm.fileExists(atPath: destination.appendingPathComponent($0).path) }
                guard clashes.isEmpty else {
                    throw SetupError("\(destination.lastPathComponent) already contains \(clashes.prefix(3).joined(separator: ", ")) \u{2014} choose an empty folder.")
                }
                for item in items {
                    append("Moving \(item)\n")
                    let from = source.appendingPathComponent(item)
                    let to = destination.appendingPathComponent(item)
                    try await Task.detached { try FileManager.default.moveItem(at: from, to: to) }.value
                    moved.append((from, to))
                }
                if destination.path == DriveNumenorSync.defaultDataDirectory.standardizedFileURL.path {
                    UserDefaults.standard.removeObject(forKey: DriveNumenorSync.dataDirectoryKey)
                } else {
                    UserDefaults.standard.set(destination.path, forKey: DriveNumenorSync.dataDirectoryKey)
                }
                objectWillChange.send()
                append("Projects folder is now \(destination.path)\n")
                state = .stopped
                start()
            } catch {
                // Put back whatever already moved, so the projects folder stays complete where it was.
                for pair in moved.reversed() {
                    _ = try? await Task.detached { try FileManager.default.moveItem(at: pair.to, to: pair.from) }.value
                }
                state = .failed("Couldn\u{2019}t move the projects: \(error.localizedDescription) Everything was left in \(source.path).")
                start()
            }
        }
    }

    /// Switches to a projects folder that already exists (e.g. the Google Drive folder another Mac moved its
    /// projects into) without moving anything. The previous folder stays listed as an extra project folder,
    /// so the projects in it don't disappear from Numenor.
    func useProjectsFolder(_ target: URL) {
        guard !isWorking else { return }
        let previous = dataDirectory.standardizedFileURL
        let destination = target.standardizedFileURL
        guard destination.path != previous.path else { return }
        terminateProcess()
        do {
            try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
            let listFile = destination.appendingPathComponent(".numenor-folders.json")
            var folders: [String] = []
            if let data = try? Data(contentsOf: listFile),
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let existing = json["folders"] as? [String] {
                folders = existing
            }
            let previousHasProjects = ((try? FileManager.default.contentsOfDirectory(atPath: previous.path)) ?? [])
                .contains { FileManager.default.fileExists(atPath: previous.appendingPathComponent($0).appendingPathComponent("project.json").path) }
            if previousHasProjects, !folders.contains(previous.path) {
                folders.append(previous.path)
                let data = try JSONSerialization.data(withJSONObject: ["folders": folders], options: [.prettyPrinted])
                try data.write(to: listFile)
            }
            if destination.path == DriveNumenorSync.defaultDataDirectory.standardizedFileURL.path {
                UserDefaults.standard.removeObject(forKey: DriveNumenorSync.dataDirectoryKey)
            } else {
                UserDefaults.standard.set(destination.path, forKey: DriveNumenorSync.dataDirectoryKey)
            }
            objectWillChange.send()
            append("Projects folder is now \(destination.path)\n")
        } catch {
            state = .failed("Couldn\u{2019}t switch the projects folder: \(error.localizedDescription)")
        }
        start()
    }

    // MARK: - Setup

    /// A digest of every file in the bundled source, so a changed Numenor (new Maziar build) is noticed.
    private static func digest(of directory: URL, only file: String? = nil) -> String? {
        let fm = FileManager.default
        var hasher = SHA256()
        if let file {
            guard let data = try? Data(contentsOf: directory.appendingPathComponent(file)) else { return nil }
            hasher.update(data: data)
        } else {
            guard let walker = fm.enumerator(at: directory, includingPropertiesForKeys: [.isRegularFileKey]) else { return nil }
            var paths: [String] = []
            for case let url as URL in walker {
                let rel = String(url.path.dropFirst(directory.path.count))
                if rel.contains("/node_modules") || rel.contains("/dist/") || rel.hasSuffix(".DS_Store") {
                    if (try? url.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory == true { walker.skipDescendants() }
                    continue
                }
                if (try? url.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true { paths.append(rel) }
            }
            for rel in paths.sorted() {
                hasher.update(data: Data(rel.utf8))
                if let data = try? Data(contentsOf: directory.appendingPathComponent(rel)) { hasher.update(data: data) }
            }
        }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    private static func numenorVersion(in directory: URL) -> [Int]? {
        let manifest = directory.appendingPathComponent("package.json")
        guard let data = try? Data(contentsOf: manifest),
              let package = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let version = package["version"] as? String else { return nil }
        let parts = version.split(separator: ".").compactMap { Int($0) }
        return parts.count == 3 ? parts : nil
    }

    /// Brings the set-up copy in line with the bundled source. A no-op (apart from hashing ~3 MB) when
    /// nothing changed; otherwise copies, runs `npm install` if the lockfile changed, and rebuilds.
    private func setUpIfNeeded(force: Bool) async throws {
        guard let source = Self.bundledSource, let wanted = Self.digest(of: source) else {
            throw SetupError("Numenor's files are missing from this copy of Maziar. Rebuild Maziar (./build_app.sh release).")
        }
        let current = (try? String(contentsOf: sourceMarker, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
        if !force, current == wanted, isInstalled { return }
        if isInstalled, let bundled = Self.numenorVersion(in: source),
           let installed = Self.numenorVersion(in: appDirectory), bundled.lexicographicallyPrecedes(installed) {
            return
        }

        state = .working("Checking for Node.js\u{2026}")
        try await requireTool("node", help: "Node.js 18 or newer is required. Install it from nodejs.org (or `brew install node`), then try again.")
        try await requireTool("npm", help: "npm was not found. It comes with Node.js — install it from nodejs.org, then try again.")
        try FileManager.default.createDirectory(at: appDirectory, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: dataDirectory, withIntermediateDirectories: true)

        state = .working("Copying Numenor\u{2026}")
        // --delete removes files dropped from Numenor; dependencies, the build output and markers stay.
        try await shell(
            "/usr/bin/rsync -a --delete --exclude node_modules --exclude apps/frontend/dist --exclude '.maziar-*' --exclude '.numenor-*' --exclude data --exclude .DS_Store "
                + "\(shellQuote(source.path + "/")) \(shellQuote(appDirectory.path + "/"))",
            cwd: nil)

        let lock = Self.digest(of: appDirectory, only: "package-lock.json") ?? ""
        let installedLock = (try? String(contentsOf: lockMarker, encoding: .utf8))?.trimmingCharacters(in: .whitespacesAndNewlines)
        let modulesExist = FileManager.default.fileExists(atPath: appDirectory.appendingPathComponent("node_modules").path)
        if force || !modulesExist || installedLock != lock {
            state = .working("Installing dependencies (a few minutes the first time)\u{2026}")
            try await shell("npm install --no-audit --no-fund", cwd: appDirectory)
            try? lock.write(to: lockMarker, atomically: true, encoding: .utf8)
        }

        state = .working("Building the Numenor interface\u{2026}")
        try await shell("npm run build", cwd: appDirectory)
        guard isInstalled else { throw SetupError("The build finished but the interface files are missing.") }
        try? wanted.write(to: sourceMarker, atomically: true, encoding: .utf8)
    }

    // MARK: - Launch

    private func launch() async {
        do {
            try await setUpIfNeeded(force: false)
            state = .starting
            stopStaleServer()
            guard let port = Self.freePort() else { throw SetupError("No free local port was found.") }
            try FileManager.default.createDirectory(at: dataDirectory, withIntermediateDirectories: true)

            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/bin/zsh")
            process.arguments = ["-lc", "exec node apps/backend/src/index.js"]
            process.currentDirectoryURL = appDirectory
            var env = Self.environment()
            env["PORT"] = String(port)
            env["NUMENOR_DATA_DIR"] = dataDirectory.path
            // Per-Mac state (who each project is shared with, projects shared with me) stays out of the
            // projects folder, which may be in Google Drive. Edits made here are recorded under this name.
            env["NUMENOR_STATE_DIR"] = baseDirectory.path
            let fullName = NSFullUserName().trimmingCharacters(in: .whitespaces)
            env["NUMENOR_OWNER_NAME"] = fullName.isEmpty ? NSUserName() : fullName
            // The invite-signing secret stays on this Mac (not in the projects folder, which may be in Google Drive).
            if let secret = collabSecret() { env["NUMENOR_COLLAB_TOKEN_SECRET"] = secret }
            // Only this Mac can reach the editor — nobody else on the network.
            env["NUMENOR_HOST"] = "127.0.0.1"
            // After updating itself from GitHub, Numenor exits with code 75 and Maziar starts it again.
            env["NUMENOR_SUPERVISED"] = "1"
            if let helper = Self.spellHelperURL { env["MAZIAR_SPELL_HELPER"] = helper.path }
            if let executable = Bundle.main.executableURL {
                let helper = executable.deletingLastPathComponent().appendingPathComponent("NumenorAI")
                if FileManager.default.isExecutableFile(atPath: helper.path) { env["NUMENOR_AI_HELPER"] = helper.path }
            }
            // Claude Code / Codex CLIs for inline chat ("%%ai:") and Ask AI (Settings → Accounts → AI Command-Line Tools).
            let cliPaths = await Task.detached { AICLIToolsModel.environment() }.value
            env.merge(cliPaths) { _, new in new }
            process.environment = env

            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = pipe
            pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
                let data = handle.availableData
                guard !data.isEmpty, let text = String(data: data, encoding: .utf8) else { return }
                Task { @MainActor in self?.append(text) }
            }
            stopRequested = false
            process.terminationHandler = { [weak self] proc in
                // Node prints a crash's stack trace as it dies; give the pipe a moment to deliver it
                // before letting go, or the log loses exactly the lines that say why it stopped.
                Task { @MainActor [weak self] in
                    try? await Task.sleep(nanoseconds: 500_000_000)
                    pipe.fileHandleForReading.readabilityHandler = nil
                    self?.processEnded(proc)
                }
            }
            try process.run()
            self.process = process
            try? "\(process.processIdentifier)".write(to: pidFile, atomically: true, encoding: .utf8)

            let url = URL(string: "http://127.0.0.1:\(port)/")!
            if await waitUntilHealthy(port: port) {
                if self.process === process {
                    state = .running(url)
                    startSharePolling()
                }
            } else if self.process === process {
                terminateProcess()
                state = .failed("Numenor did not start. See the log below.")
            }
        } catch {
            process = nil
            state = .failed(error.localizedDescription)
        }
    }

    private func processEnded(_ proc: Process) {
        guard process === proc else { return }
        process = nil
        if stopRequested { return }
        if proc.terminationStatus == 75 {
            // Numenor updated itself (Update in its own window): run the new version. The set-up copy now
            // differs from the bundled one on purpose; it's replaced again only by a newer Maziar build.
            append("\nNumenor was updated — restarting…\n")
            state = .stopped
            start()
            return
        }
        state = .failed("Numenor stopped unexpectedly (exit code \(proc.terminationStatus)). See the log below.")
    }

    private func terminateProcess() {
        shareTimer?.invalidate()
        shareTimer = nil
        share = Share()
        stopRequested = true
        if let proc = process, proc.isRunning { proc.terminate() }
        process = nil
        try? FileManager.default.removeItem(at: pidFile)
    }

    private func waitUntilHealthy(port: Int) async -> Bool {
        let url = URL(string: "http://127.0.0.1:\(port)/api/health")!
        for _ in 0..<60 {
            if process?.isRunning != true { return false }
            var request = URLRequest(url: url)
            request.timeoutInterval = 1
            if let (_, response) = try? await URLSession.shared.data(for: request),
               (response as? HTTPURLResponse)?.statusCode == 200 { return true }
            try? await Task.sleep(nanoseconds: 500_000_000)
        }
        return false
    }

    // MARK: - Sharing

    private func shareEndpoint(_ path: String) -> URL? {
        guard case .running(let base) = state else { return nil }
        return URL(string: path, relativeTo: base)
    }

    private func startSharePolling() {
        shareTimer?.invalidate()
        refreshShare()
        shareTimer = Timer.scheduledTimer(withTimeInterval: 5, repeats: true) { _ in
            Task { @MainActor in NumenorServer.shared.refreshShare() }
        }
    }

    func refreshShare() {
        guard let url = shareEndpoint("/api/share/status") else { return }
        Task {
            guard let (data, _) = try? await URLSession.shared.data(from: url),
                  let json = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return }
            let next = Share(active: json["active"] as? Bool ?? false, url: json["url"] as? String ?? "", provider: json["provider"] as? String ?? "")
            if next != share { share = next }
        }
    }

    /// Turns the public link off — every invite link stops working.
    func stopSharing() {
        guard let url = shareEndpoint("/api/share/stop") else { return }
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = Data("{}".utf8)
        Task {
            _ = try? await URLSession.shared.data(for: request)
            refreshShare()
        }
    }

    // MARK: - Shell helpers

    private struct SetupError: LocalizedError {
        let message: String
        init(_ message: String) { self.message = message }
        var errorDescription: String? { message }
    }

    static var hasTeXLiveCompilers: Bool {
        let directories = (environment()["PATH"] ?? "").split(separator: ":")
        let engines = ["pdflatex", "xelatex", "lualatex", "latexmk"]
        return engines.allSatisfy { engine in
            directories.contains { directory in
                FileManager.default.isExecutableFile(atPath: "\(directory)/\(engine)")
            }
        }
    }

    /// A GUI app inherits a bare PATH, so Homebrew's and TeX's folders are added explicitly — `node`,
    /// `npm`, and the `latexmk`/`synctex`/`tectonic` Numenor compiles with all live there.
    private static func environment() -> [String: String] {
        var env = ProcessInfo.processInfo.environment
        let extra = ["/opt/homebrew/bin", "/opt/homebrew/sbin", "/usr/local/bin", "/Library/TeX/texbin"]
        let existing = env["PATH"].map { [$0] } ?? ["/usr/bin:/bin:/usr/sbin:/sbin"]
        env["PATH"] = (extra + existing).joined(separator: ":")
        return env
    }

    private func shellQuote(_ value: String) -> String {
        "'" + value.replacingOccurrences(of: "'", with: "'\\''") + "'"
    }

    private func requireTool(_ name: String, help: String) async throws {
        do { try await shell("command -v \(name)", cwd: nil, logOutput: false) }
        catch { throw SetupError(help) }
    }

    private func shell(_ command: String, cwd: URL?, logOutput: Bool = true) async throws {
        if logOutput { append("$ \(command)\n") }
        let environment = Self.environment()
        let status: Int32 = await withCheckedContinuation { continuation in
            let process = Process()
            process.executableURL = URL(fileURLWithPath: "/bin/zsh")
            process.arguments = ["-lc", command]
            process.currentDirectoryURL = cwd
            process.environment = environment
            let pipe = Pipe()
            process.standardOutput = pipe
            process.standardError = pipe
            pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
                let data = handle.availableData
                guard logOutput, !data.isEmpty, let text = String(data: data, encoding: .utf8) else { return }
                Task { @MainActor in self?.append(text) }
            }
            process.terminationHandler = { proc in
                pipe.fileHandleForReading.readabilityHandler = nil
                continuation.resume(returning: proc.terminationStatus)
            }
            do { try process.run() } catch {
                pipe.fileHandleForReading.readabilityHandler = nil
                continuation.resume(returning: -1)
            }
        }
        guard status == 0 else { throw SetupError("`\(command.prefix(60))` failed (exit code \(status)). See the log below.") }
    }

    private func append(_ text: String) {
        log += text
        if log.count > 30_000 { log = String(log.suffix(24_000)) }
    }

    /// The first unused TCP port from 8787 (Numenor's own default) upward, checked by binding to it.
    private static func freePort() -> Int? {
        for port in 8787...8830 {
            let fd = socket(AF_INET, SOCK_STREAM, 0)
            guard fd >= 0 else { continue }
            defer { close(fd) }
            // Like Node's own listen: a port just released (e.g. Numenor restarting after an update) still
            // counts as free, so Numenor keeps its address instead of moving to the next port.
            var on: Int32 = 1
            setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
            var addr = sockaddr_in()
            addr.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
            addr.sin_family = sa_family_t(AF_INET)
            addr.sin_port = in_port_t(port).bigEndian
            addr.sin_addr = in_addr(s_addr: inet_addr("127.0.0.1"))
            let result = withUnsafePointer(to: &addr) {
                $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
                }
            }
            if result == 0 { return port }
        }
        return nil
    }
}
