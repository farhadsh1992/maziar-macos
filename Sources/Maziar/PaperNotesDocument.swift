import CryptoKit
import Foundation

/// One titled note within a paper's notes file — the notes page holds any number of these, but
/// they're always serialized into (and read back from) the single plain-text `.txt` companion
/// file `LibraryStore` already manages, not one file per note. The format is plain Markdown-style
/// headers (`## Title`) specifically so the raw `.txt` file still reads sensibly if opened outside
/// Maziar (Finder Quick Look, a text editor, a Markdown viewer) rather than being some
/// Maziar-only encoding.
struct PaperNote: Identifiable, Equatable {
    var id = UUID()
    var title: String
    var body: String
}

enum PaperNotesDocument {
    private static let idPrefix = "<!-- maziar-note-id:"

    private static func storedID(in line: String) -> UUID? {
        guard line.hasPrefix(idPrefix), line.hasSuffix(" -->") else { return nil }
        return UUID(uuidString: String(line.dropFirst(idPrefix.count).dropLast(4)))
    }

    private static func legacyID(title: String, body: String, occurrence: Int) -> UUID {
        let data = (try? JSONEncoder().encode([title, body, String(occurrence)])) ?? Data()
        let b = Array(SHA256.hash(data: data).prefix(16))
        return UUID(uuid: (b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
                           b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]))
    }

    /// `## Title` on its own line starts a note; every line after it (until the next `## ` line or
    /// the end of the file) is that note's body. Content before the first `## ` line — i.e. a
    /// notes file written before this feature existed, or a fresh legacy migration from
    /// `LibraryEntry.notes` — becomes one untitled note rather than being discarded, so nothing a
    /// user already wrote is ever silently lost by upgrading to titled notes.
    static func decode(_ text: String) -> [PaperNote] {
        guard !text.isEmpty else { return [] }
        let lines = text.components(separatedBy: "\n")
        var notes: [PaperNote] = []
        var currentTitle: String?
        var currentBody: [String] = []
        var occurrences: [String: Int] = [:]
        var used = Set<UUID>()

        func flush() {
            guard currentTitle != nil || !currentBody.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }
            let stored = currentTitle == nil ? nil : currentBody.first.flatMap(storedID(in:))
            let bodyLines = stored == nil ? currentBody[...] : currentBody.dropFirst()
            let body = bodyLines.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
            let title = currentTitle ?? ""
            let key = String(title.count) + ":" + title + body
            let occurrence = occurrences[key, default: 0]
            occurrences[key] = occurrence + 1
            let id = stored.flatMap { used.contains($0) ? nil : $0 } ?? legacyID(title: title, body: body, occurrence: occurrence)
            used.insert(id)
            notes.append(PaperNote(id: id, title: title, body: body))
        }

        for line in lines {
            if line.hasPrefix("## ") {
                flush()
                currentTitle = String(line.dropFirst(3))
                currentBody = []
            } else {
                currentBody.append(line)
            }
        }
        flush()
        return notes
    }

    static func encode(_ notes: [PaperNote]) -> String {
        notes.map { note in
            let titleLine = "## \(note.title)\n\(idPrefix)\(note.id.uuidString) -->"
            return note.body.isEmpty ? titleLine : "\(titleLine)\n\(note.body)"
        }.joined(separator: "\n\n")
    }
}
