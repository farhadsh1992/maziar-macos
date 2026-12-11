import SwiftUI

struct LibraryAgenticSettings: View {
    @EnvironmentObject private var library: LibraryStore
    @EnvironmentObject private var projects: PaperStore
    @EnvironmentObject private var access: LibraryAgentic
    @State private var selection: String?
    @State private var draft: MaziarMCPClient?

    var body: some View {
        Form {
            Section("MCP access") {
                Toggle("Allow MCP connections", isOn: Binding(get: { access.enabled }, set: access.setEnabled))
                Text(access.enabled ? access.connectionStatus : "All MCP clients are blocked. Saved permissions are kept.")
                    .foregroundStyle(.secondary)
            }
            Section("Connecting apps") {
                if access.clients.isEmpty { Text("New apps appear here when they connect.").foregroundStyle(.secondary) }
                ForEach(access.clients) { client in
                    Button {
                        selection = client.id
                        draft = client
                    } label: {
                        LabeledContent(client.label, value: "\(client.status.rawValue.capitalized) · \(client.id.prefix(12))")
                    }.buttonStyle(.plain)
                }
            }
            if let draft {
                Section("Library access for \(draft.label)") {
                    selectAllRow("All collections and papers",
                                 ids: [(\MaziarMCPClient.groups, library.groups.map(\.id)),
                                       (\MaziarMCPClient.papers, library.entries.map(\.id))])
                    if !library.groups.isEmpty {
                        selectAllRow("All collections", ids: [(\MaziarMCPClient.groups, library.groups.map(\.id))])
                    }
                    selectAllRow("All papers", ids: [(\MaziarMCPClient.papers, library.entries.map(\.id))])
                    ForEach(library.groups) { group in
                        Toggle("Collection · \(group.name)", isOn: allowed(group.id, in: \.groups))
                    }
                    ForEach(library.entries) { paper in
                        Toggle(paper.title, isOn: allowed(paper.id, in: \.papers))
                    }
                }
                Section("Project Manager access for \(draft.label)") {
                    selectAllRow("All projects", ids: [(\MaziarMCPClient.projects, projects.papers.map(\.id))])
                    ForEach(projects.papers) { project in
                        Toggle(project.title, isOn: allowed(project.id, in: \.projects))
                    }
                }
                Section {
                    HStack {
                        Button(draft.status == .approved ? "Save permissions" : "Approve selected access") {
                            decide(.approved)
                        }.disabled(!access.enabled)
                        Button("Deny access", role: .destructive) { decide(.denied) }
                    }
                    Text("Clients can read selected records. A collection includes its current and future papers.")
                        .foregroundStyle(.secondary)
                }
            }
        }
        .formStyle(.grouped)
        .onAppear { selectRequest() }
        .onChange(of: access.clients) { _, _ in selectRequest() }
    }

    private func selectRequest() {
        guard selection == nil, let request = access.clients.first(where: { $0.status == .pending }) else { return }
        selection = request.id
        draft = request
    }

    private func allowed(_ id: UUID, in keyPath: WritableKeyPath<MaziarMCPClient, Set<UUID>>) -> Binding<Bool> {
        Binding {
            draft?[keyPath: keyPath].contains(id) ?? false
        } set: { value in
            if value { draft?[keyPath: keyPath].insert(id) } else { draft?[keyPath: keyPath].remove(id) }
        }
    }

    /// One row with "Select all" / "Clear" buttons for the given sets of ids in the draft.
    private func selectAllRow(_ title: String, ids: [(WritableKeyPath<MaziarMCPClient, Set<UUID>>, [UUID])]) -> some View {
        let total = ids.reduce(0) { $0 + $1.1.count }
        let chosen = ids.reduce(0) { sum, entry in sum + entry.1.filter { draft?[keyPath: entry.0].contains($0) ?? false }.count }
        return HStack {
            Text(title).bold()
            Text("\(chosen) of \(total)").foregroundStyle(.secondary)
            Spacer()
            Button("Select all") {
                for (keyPath, values) in ids { draft?[keyPath: keyPath].formUnion(values) }
            }.disabled(total == 0 || chosen == total)
            Button("Clear") {
                for (keyPath, values) in ids { draft?[keyPath: keyPath].subtract(values) }
            }.disabled(chosen == 0)
        }
    }

    private func decide(_ status: MaziarMCPClient.Status) {
        guard var updated = draft else { return }
        updated.status = status
        access.save(updated)
        draft = updated
    }
}

struct LibraryAgenticRequestNotice: ViewModifier {
    @Environment(\.openSettings) private var openSettings
    @EnvironmentObject private var appState: AppState
    @ObservedObject var access: LibraryAgentic
    @State private var notice: MaziarMCPClient?
    @State private var seen = Set<String>()

    func body(content: Content) -> some View {
        content.onChange(of: access.clients.map(\.id), initial: true) { _, _ in
            guard let request = access.clients.last(where: { $0.status == .pending && !seen.contains($0.id) }) else { return }
            seen.formUnion(access.clients.map(\.id))
            notice = request
        }
        .alert("MCP access request", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })) {
            Button("Review permissions") {
                appState.settingsTab = .mcp
                openSettings()
            }
            Button("Later", role: .cancel) {}
        } message: {
            if let notice { Text("\(notice.label) requested access. Client fingerprint \(notice.id.prefix(12)).") }
        }
    }
}
