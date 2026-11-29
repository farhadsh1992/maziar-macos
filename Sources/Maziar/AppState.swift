import Foundation

enum Route: Equatable {
    case projectList
    case editor(Project)
}

/// The top-level destination shown by the outer sidebar (visible whenever `route == .projectList`,
/// hidden once a project is open — the editor takes the whole window like Overleaf's does).
enum AppSection: String, CaseIterable, Identifiable {
    case papers
    case projects
    /// Stored as "openPrism" (its name before it became Numenor) so saved section order and icons carry over.
    case numenor = "openPrism"
    case conferences
    case journals
    case library
    case library2
    case diagrams

    var id: String { rawValue }

    var title: String {
        switch self {
        case .papers: return "Projects"
        case .projects: return "Editor"
        case .numenor: return "Numenor"
        case .conferences: return "Conferences"
        case .journals: return "Journals"
        case .library: return "Library"
        case .library2: return "Library2"
        case .diagrams: return "Diagrams"
        }
    }

    var icon: String {
        switch self {
        case .papers: return "doc.badge.clock"
        case .projects: return "doc.richtext"
        case .numenor: return "triangle"
        case .conferences: return "calendar.badge.clock"
        case .journals: return "book.closed"
        case .library: return "books.vertical"
        case .library2: return "books.vertical.fill"
        case .diagrams: return "flowchart"
        }
    }
}

/// Which Settings tab is selected — set right before calling `openSettings()` from a page's own
/// "Setting" button so the window opens directly on that page's settings instead of always
/// landing on Appearance, and left as-is (SwiftUI's `TabView(selection:)` keeps whatever the user
/// last clicked) the rest of the time.
enum SettingsTab: String, CaseIterable, Identifiable {
    case appearance
    case latex
    case ai
    case conferences
    case journals
    case library
    case projects
    case mcp
    case customPages
    case accounts
    case backup
    case about

    var id: String { rawValue }
}

@MainActor
final class AppState: ObservableObject {
    @Published var route: Route = .projectList
    /// Start-up section. `open Maziar.app --args -MaziarOpenSection <rawValue>` (e.g. `openPrism` for
    /// Numenor) opens a specific one — handy for checking a section after a build without clicking.
    @Published var section: AppSection = UserDefaults.standard.string(forKey: "MaziarOpenSection")
        .flatMap(AppSection.init(rawValue:)) ?? .papers
    /// Non-nil when a user-added custom page (Settings → Custom Pages) is the active sidebar
    /// selection instead of one of the fixed `AppSection` cases — kept separate from `section`
    /// since `AppSection` is a fixed, `CaseIterable` enum that can't grow a case per custom page.
    /// Selecting any built-in section clears this back to nil.
    @Published var selectedCustomPageID: UUID?
    @Published var settingsTab: SettingsTab = .appearance

    func open(_ project: Project) {
        route = .editor(project)
    }

    func closeProject() {
        route = .projectList
    }
}
