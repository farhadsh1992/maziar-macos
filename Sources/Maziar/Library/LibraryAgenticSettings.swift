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
                        LabeledContent(client.label, value: "(client.status.rawValue.capitalized) · (client.id.prefix(12))")
                    }.buttonStyle(.plain)
                }
            }
            if let draft {
                Section("Library access for (draft.label)") {
                    ForEach(library.groups) { group in
                        Toggle("Collection · (group.name)", isOn: allowed(group.id, in: \.groups))
                    }
                    ForEach(library.entries) { paper in
                        Toggle(paper.title, isOn: allowed(paper.id, in: \.papers))
                    }
                }
                Section("Project Manager access for (draft.label)") {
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
            if let notice { Text("(notice.label) requested access. Client fingerprint (notice.id.prefix(12)).") }
        }
    }
}
