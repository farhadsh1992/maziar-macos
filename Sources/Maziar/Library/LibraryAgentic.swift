import AppKit
import CryptoKit
import Foundation
import Network
import PDFKit
import Combine

struct MaziarMCPClient: Codable, Identifiable, Equatable {
    enum Status: String, Codable { case pending, approved, denied }
    let id: String
    let label: String
    var status = Status.pending
    var papers = Set<UUID>()
    var groups = Set<UUID>()
    var projects = Set<UUID>()
}

@MainActor
final class LibraryAgentic: ObservableObject {
    @Published private(set) var clients: [MaziarMCPClient] = []
    @Published private(set) var enabled = true
    @Published private(set) var connectionStatus = "Starting local connection…"

    private var listener: NWListener?
    private let networkQueue = DispatchQueue(label: "maziar.max-agentic")
    private let preferences: UserDefaults

    init(preferences: UserDefaults = .standard) {
        self.preferences = preferences
        enabled = preferences.object(forKey: "maxAgentic.enabled") as? Bool ?? true
        if let saved = preferences.data(forKey: "maxAgentic.clients") {
            clients = (try? JSONDecoder().decode([MaziarMCPClient].self, from: saved)) ?? []
        }
    }

    func setEnabled(_ value: Bool) {
        enabled = value
        preferences.set(value, forKey: "maxAgentic.enabled")
    }

    func save(_ client: MaziarMCPClient) {
        if let index = clients.firstIndex(where: { $0.id == client.id }) {
            clients[index] = client
        } else {
            clients.append(client)
        }
        if let data = try? JSONEncoder().encode(clients) {
            preferences.set(data, forKey: "maxAgentic.clients")
        }
    }

    private func identity(_ request: [String: Any]) throws -> (id: String, label: String) {
        guard let client = request["client"] as? [String: Any],
              let key = client["key"] as? String, key.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil,
              let label = (client["label"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !label.isEmpty, label.count <= 120 else {
            throw LibraryToolError("Invalid MCP client identity.")
        }
        let id = SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
        return (id, label)
    }

    private func connect(_ request: [String: Any]) throws -> [String: Any] {
        guard enabled else { return ["status": "off"] }
        let (id, label) = try identity(request)
        if let client = clients.first(where: { $0.id == id }) {
            return ["id": id, "status": client.status.rawValue]
        }
        guard clients.filter({ $0.status == .pending }).count < 25 else {
            throw LibraryToolError("Review pending MCP clients first.")
        }
        save(MaziarMCPClient(id: id, label: label))
        return ["id": id, "status": "pending"]
    }

    nonisolated static var defaultSocket: URL {
        FileManager.default.homeDirectoryForCurrentUser
            .appendingPathComponent("Library/Application Support/Maziar/MAXAgentic/library.sock")
    }

    func start(library: LibraryStore, projects: PaperStore, socket: URL = LibraryAgentic.defaultSocket) {
        guard listener == nil else { return }
        do {
            let directory = socket.deletingLastPathComponent()
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true,
                                                    attributes: [.posixPermissions: 0o700])
            try FileManager.default.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
            // A quit Maziar leaves its socket file behind, and NWListener cannot bind over it
            // (allowLocalEndpointReuse does not help). Remove the file only when nothing answers on it,
            // so a socket another running Maziar still serves is never taken over.
            if FileManager.default.fileExists(atPath: socket.path), !Self.socketAnswers(socket.path) {
                try? FileManager.default.removeItem(at: socket)
            }
            let parameters = NWParameters.tcp
            parameters.requiredLocalEndpoint = .unix(path: socket.path)
            parameters.allowLocalEndpointReuse = true
            let server = try NWListener(using: parameters)
            server.stateUpdateHandler = { [weak self] state in
                Task { @MainActor in
                    switch state {
                    case .ready: self?.connectionStatus = "Local MCP connection ready"
                    case .failed(let error): self?.connectionStatus = "Local connection unavailable: \(error)"
                    default: break
                    }
                }
            }
            let queue = networkQueue
            server.newConnectionHandler = { [weak self, weak library, weak projects] connection in
                guard let self, let library, let projects else { connection.cancel(); return }
                connection.start(queue: queue)
                queue.asyncAfter(deadline: .now() + 60) { connection.cancel() }
                Self.receive(connection, buffer: Data()) { data in
                    Task { @MainActor in
                        let response = self.respond(data, library: library, projects: projects)
                        connection.send(content: response, completion: .contentProcessed { _ in connection.cancel() })
                    }
                }
            }
            listener = server
            server.start(queue: queue)
        } catch {
            connectionStatus = "Local connection unavailable: \(error.localizedDescription)"
        }
    }

    /// True when a process accepts connections on the Unix socket at `path`.
    private nonisolated static func socketAnswers(_ path: String) -> Bool {
        let descriptor = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
        guard descriptor >= 0 else { return true }
        defer { Darwin.close(descriptor) }
        var address = sockaddr_un()
        address.sun_family = sa_family_t(AF_UNIX)
        let bytes = Array(path.utf8)
        guard bytes.count < MemoryLayout.size(ofValue: address.sun_path) else { return true }
        withUnsafeMutableBytes(of: &address.sun_path) { buffer in
            buffer.copyBytes(from: bytes)
            buffer[bytes.count] = 0
        }
        let result = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.connect(descriptor, $0, socklen_t(MemoryLayout<sockaddr_un>.size))
            }
        }
        return result == 0
    }

    private nonisolated static func receive(_ connection: NWConnection, buffer: Data, completion: @escaping @Sendable (Data) -> Void) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 8192) { chunk, _, complete, error in
            guard let chunk, error == nil else { connection.cancel(); return }
            let data = buffer + chunk
            guard data.count <= 8192 else { connection.cancel(); return }
            if let end = data.firstIndex(of: 10) {
                completion(Data(data[..<end]))
            } else if complete {
                connection.cancel()
            } else {
                receive(connection, buffer: data, completion: completion)
            }
        }
    }

    private func respond(_ data: Data, library: LibraryStore, projects: PaperStore) -> Data {
        let response: [String: Any]
        do {
            guard let request = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                throw LibraryToolError("Invalid tool request.")
            }
            if request["action"] as? String == "connect" {
                response = ["result": try connect(request)]
            } else {
                guard enabled else { throw LibraryToolError("MCP is off in Maziar Settings.") }
                let (id, _) = try identity(request)
                guard let client = clients.first(where: { $0.id == id }), client.status == .approved else {
                    throw LibraryToolError("Review this client in Maziar Settings → MCP.")
                }
                guard let name = request["name"] as? String, let args = request["args"] as? [String: Any] else {
                    throw LibraryToolError("Invalid tool request.")
                }
                response = ["result": try call(name, args: args, client: client, library: library, projects: projects)]
            }
        } catch {
            response = ["error": error.localizedDescription]
        }
        var encoded = (try? JSONSerialization.data(withJSONObject: response)) ?? Data(#"{"error":"Invalid library result."}"#.utf8)
        encoded.append(10)
        return encoded
    }

    private func call(_ name: String, args: [String: Any], client: MaziarMCPClient, library: LibraryStore, projects: PaperStore) throws -> [String: Any] {
        if name == "maziar_list_projects" || name == "maziar_project" {
            let available = projects.papers.filter { client.projects.contains($0.id) }
            if name == "maziar_list_projects" {
                return ["projects": available.map { ["id": $0.id.uuidString, "title": $0.title] }]
            }
            guard let id = (args["projectId"] as? String).flatMap(UUID.init(uuidString:)),
                  let paper = available.first(where: { $0.id == id }) else {
                throw LibraryToolError("Project is unavailable for this client.")
            }
            let formatter = ISO8601DateFormatter()
            return ["id": id.uuidString, "title": paper.title, "description": paper.ideaDescription,
                    "tasks": paper.tasks.map { task -> [String: Any] in
                ["id": task.id.uuidString, "title": task.text, "done": task.isDone,
                 "dueDate": task.dueDate.map { formatter.string(from: $0) as Any } ?? NSNull(),
                 "notes": task.notes,
                 "subtasks": task.subtasks.map { ["id": $0.id.uuidString, "title": $0.text, "done": $0.isDone] }]
            }]
        }
        let existingGroups = client.groups.intersection(library.groups.map(\.id))
        let shared = library.entries.filter { entry in
            client.papers.contains(entry.id) || !existingGroups.isDisjoint(with: entry.groupFileNames.keys)
        }
        if name == "maziar_search_papers" {
            guard let query = args["query"] as? String, !query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  query.count <= 200 else { throw LibraryToolError("Enter a search query of up to 200 characters.") }
            return search(query.trimmingCharacters(in: .whitespacesAndNewlines), includePDF: args["includePdfText"] as? Bool == true, entries: shared, library: library)
        }
        guard let id = (args["paperId"] as? String).flatMap(UUID.init(uuidString:)),
              let entry = shared.first(where: { $0.id == id }) else {
            throw LibraryToolError("Paper is unavailable or has not been shared with MAX Agentic.")
        }
        let document = library.primaryURL(for: entry).flatMap(PDFDocument.init(url:))
        let paperId = entry.id.uuidString
        switch name {
        case "maziar_paper":
            return ["paper": metadata(entry), "pageCount": document.map { $0.pageCount as Any } ?? NSNull()]
        case "maziar_pdf_pages":
            guard let document else { throw LibraryToolError("PDF is unavailable.") }
            let pages = try pageRange(args, count: document.pageCount, required: true)
            return ["paperId": paperId, "pageCount": document.pageCount, "pages": pages.map { pageNumber -> [String: Any] in
                let text = document.page(at: pageNumber - 1)?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                return ["page": pageNumber, "text": text.isEmpty ? NSNull() : String(text.prefix(30000)) as Any,
                        "status": text.isEmpty ? "no_extractable_text" : "ok", "truncated": text.count > 30000]
            }]
        case "maziar_notes":
            let raw = library.readNotes(for: entry)
            let decoded = PaperNotesDocument.decode(raw)
            let notes = decoded.prefix(100).map { note -> [String: Any] in
                return ["id": "\(paperId):note:\(note.id.uuidString)", "title": note.title,
                        "text": String(note.body.prefix(8000)), "page": NSNull(), "truncated": note.body.count > 8000]
            }
            let explicitRange = args["startPage"] != nil || args["endPage"] != nil
            let count = document?.pageCount ?? 0
            let pages = try pageRange(args, count: count, required: explicitRange)
            var annotations: [[String: Any]] = []
            var annotationsTruncated = false
            annotationPages: for pageNumber in pages {
                guard let page = document?.page(at: pageNumber - 1) else { continue }
                var keys: [String: Int] = [:]
                for annotation in page.annotations {
                    guard let type = annotation.type,
                          ["FreeText", "Highlight", "Text", "Underline", "StrikeOut", "Squiggly", "Ink"].contains(type) else { continue }
                    if annotations.count == 100 {
                        annotationsTruncated = true
                        break annotationPages
                    }
                    let key = digest([type, NSStringFromRect(annotation.bounds)])
                    let occurrence = keys[key, default: 0]
                    keys[key] = occurrence + 1
                    let text = annotation.contents ?? (type == "Highlight" ? page.selection(for: annotation.bounds)?.string : nil) ?? ""
                    annotations.append(["id": "\(paperId):annotation:\(pageNumber):\(key):\(occurrence)", "page": pageNumber,
                                        "type": type, "text": String(text.prefix(8000)), "truncated": text.count > 8000])
                }
            }
            return ["paperId": paperId, "notes": notes, "notesTruncated": decoded.count > notes.count,
                    "annotations": annotations, "annotationsTruncated": annotationsTruncated, "annotationPages": pages, "pageCount": count, "pdfAvailable": document != nil]
        default:
            throw LibraryToolError("Unknown library tool.")
        }
    }

    private func pageRange(_ args: [String: Any], count: Int, required: Bool) throws -> [Int] {
        if !required { return count == 0 ? [] : Array(1...min(count, 20)) }
        guard let start = args["startPage"] as? Int, start >= 1, start <= count else {
            throw LibraryToolError("The start page must exist in the PDF.")
        }
        let end = args["endPage"] as? Int ?? start
        guard end >= start, end <= count, end - start < 20 else {
            throw LibraryToolError("Choose an inclusive range of at most 20 existing pages.")
        }
        return Array(start...end)
    }

    private func metadata(_ entry: LibraryEntry) -> [String: Any] {
        ["id": entry.id.uuidString, "title": entry.title, "authors": entry.authors as Any? ?? NSNull(),
         "year": entry.year as Any? ?? NSNull(), "venue": entry.venue as Any? ?? NSNull(),
         "doi": entry.doi as Any? ?? NSNull(), "abstract": entry.abstract as Any? ?? NSNull(), "tags": entry.tags]
    }

    private func digest(_ values: [String]) -> String {
        let data = (try? JSONEncoder().encode(values)) ?? Data()
        return SHA256.hash(data: data).prefix(16).map { String(format: "%02x", $0) }.joined()
    }

    private func search(_ query: String, includePDF: Bool, entries: [LibraryEntry], library: LibraryStore) -> [String: Any] {
        var matches: [[String: Any]] = []
        var pagesScanned = 0
        var hitLimit = false
        let pageBudget = 500
        for entry in entries {
            let textFields = [entry.title, entry.authors ?? "", entry.abstract ?? ""] + entry.tags
            var fields = textFields.contains { $0.localizedCaseInsensitiveContains(query) } ? ["metadata"] : []
            if library.readNotes(for: entry).localizedCaseInsensitiveContains(query) { fields.append("notes") }
            var pages: [Int] = []
            if includePDF, let url = library.primaryURL(for: entry), let doc = PDFDocument(url: url) {
                for index in 0..<doc.pageCount {
                    if pagesScanned >= pageBudget { hitLimit = true; break }
                    pagesScanned += 1
                    if doc.page(at: index)?.string?.localizedCaseInsensitiveContains(query) == true { pages.append(index + 1) }
                    if pages.count >= 10 { hitLimit = true; break }
                }
            }
            if !pages.isEmpty { fields.append("pdf") }
            if !fields.isEmpty { matches.append(["paper": metadata(entry), "matched": fields, "pages": pages]) }
            if matches.count >= 50 { hitLimit = true; break }
        }
        return ["matches": matches, "pdfPagesScanned": pagesScanned, "truncated": hitLimit]
    }
}

private struct LibraryToolError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}
