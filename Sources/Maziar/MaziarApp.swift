import SwiftUI
import AppKit

@main
struct MaziarApp: App {
    @StateObject private var appState = AppState()
    @StateObject private var store = ProjectStore()
    @StateObject private var texManager = TeXInstallationManager()
    @StateObject private var settings = AppSettings()
    @StateObject private var aiSettings = AISettings()
    @StateObject private var conferenceStore = ConferenceStore()
    @StateObject private var journalStore = JournalStore()
    @StateObject private var paperStore = PaperStore()
    @StateObject private var libraryStore = LibraryStore()
    @StateObject private var libraryAgentic = LibraryAgentic()
    @StateObject private var taskTagStore = TaskTagStore()
    @StateObject private var cvAutofillStore = CVAutofillStore()

    /// Remembers the Reader window's last size across launches — read here for `.defaultSize`
    /// (which only applies to brand-new windows going forward) and written by
    /// `PaperReaderWindow` itself whenever the user resizes one.
    @AppStorage("maziar.readerWindow.width") private var readerWindowWidth: Double = 900
    @AppStorage("maziar.readerWindow.height") private var readerWindowHeight: Double = 680

    var body: some Scene {
        WindowGroup {
            ContentView()
                .background(MainWindowLifecycle())
                .modifier(LibraryAgenticRequestNotice(access: libraryAgentic))
                .environmentObject(appState)
                .environmentObject(store)
                .environmentObject(texManager)
                .environmentObject(settings)
                .environmentObject(aiSettings)
                .environmentObject(conferenceStore)
                .environmentObject(journalStore)
                .environmentObject(paperStore)
                .environmentObject(libraryStore)
                .environmentObject(cvAutofillStore)
                .environmentObject(taskTagStore)
                .preferredColorScheme(settings.appearanceMode.colorScheme)
                .tint(settings.color(for: .buttonColor))
                .onAppear {
                    libraryAgentic.start(library: libraryStore, projects: paperStore)
                    AppUpdater.shared.start()
                    GoogleDriveAccount.shared.attach(.init(
                        app: settings, ai: aiSettings, tex: texManager, conference: conferenceStore,
                        journal: journalStore, paper: paperStore, library: libraryStore, cv: cvAutofillStore
                    ))
                }
        }
        .defaultSize(width: 1200, height: 760)
        .commands {
            CommandGroup(after: .appInfo) {
                Button("Check for Updates\u{2026}") { Task { await AppUpdater.shared.checkAndReport() } }
            }
            CommandGroup(replacing: .appInfo) {
                Button("About Maziar") {
                    var options: [NSApplication.AboutPanelOptionKey: Any] = [
                        .applicationVersion: AppUpdater.versionLabel,
                        .version: AppUpdater.shared.shortVersion,
                        .credits: NSAttributedString(
                            string: AppBranding.aboutText,
                            attributes: [.font: NSFont.systemFont(ofSize: 12)]
                        )
                    ]
                    if let logoImage = AppBranding.logoImage {
                        options[.applicationIcon] = logoImage
                    }
                    NSApplication.shared.orderFrontStandardAboutPanel(options: options)
                }
            }
        }

        Settings {
            SettingsView()
                .environmentObject(appState)
                .environmentObject(texManager)
                .environmentObject(settings)
                .environmentObject(aiSettings)
                .environmentObject(conferenceStore)
                .environmentObject(journalStore)
                .environmentObject(paperStore)
                .environmentObject(libraryStore)
                .environmentObject(libraryAgentic)
                .environmentObject(cvAutofillStore)
                .environmentObject(taskTagStore)
                .preferredColorScheme(settings.appearanceMode.colorScheme)
                .tint(settings.color(for: .buttonColor))
        }

        // Two small companion windows for a Library paper, opened via
        // `openWindow(id:value:)` with the paper's UUID — real separate OS windows (not sheets)
        // so both can stay open side by side while reading, each looking the paper back up live
        // from `libraryStore` rather than being handed a frozen copy.
        WindowGroup(id: "paper-info", for: UUID.self) { $paperID in
            if let paperID {
                PaperInfoWindow(paperID: paperID)
                    .environmentObject(libraryStore)
                    .environmentObject(aiSettings)
                    .environmentObject(settings)
                    .environmentObject(texManager)
                    .preferredColorScheme(settings.appearanceMode.colorScheme)
                    .tint(settings.color(for: .buttonColor))
            }
        }
        .defaultSize(width: 460, height: 620)
        .windowResizability(.contentSize)

        WindowGroup(id: "paper-notes", for: UUID.self) { $paperID in
            if let paperID {
                PaperNotesWindow(paperID: paperID)
                    .environmentObject(libraryStore)
                    .environmentObject(aiSettings)
                    .environmentObject(settings)
                    .environmentObject(texManager)
                    .preferredColorScheme(settings.appearanceMode.colorScheme)
                    .tint(settings.color(for: .buttonColor))
            }
        }
        .defaultSize(width: 620, height: 720)

        WindowGroup(id: "paper-reader", for: UUID.self) { $paperID in
            if let paperID {
                PaperReaderWindow(paperID: paperID)
                    .environmentObject(libraryStore)
                    .environmentObject(aiSettings)
                    .environmentObject(settings)
                    .environmentObject(texManager)
                    .preferredColorScheme(settings.readerColorScheme())
                    .tint(settings.color(for: .buttonColor))
            }
        }
        .defaultSize(width: readerWindowWidth, height: readerWindowHeight)
        .windowResizability(.contentMinSize)

        // Opened from Settings → Accounts' "Sign In…" buttons — a small embedded browser for
        // signing in to a site once, shared automatically with every other page in the app that
        // embeds the same site (see `AccountsSettingsView.swift`'s own doc comment for why).
        WindowGroup(id: "account-signin", for: String.self) { $serviceID in
            AccountSignInWindow(serviceID: serviceID)
                .preferredColorScheme(settings.appearanceMode.colorScheme)
                .tint(settings.color(for: .buttonColor))
        }
        .defaultSize(width: 520, height: 680)

        // A website shortcut from a project's top button bar — the app's embedded browser in its own window.
        WindowGroup(id: "project-web", for: ProjectWebTarget.self) { $target in
            if let target {
                CustomWebPageView(page: CustomWebPage(id: target.id, name: target.title, urlString: target.urlString))
                    .navigationTitle(target.title)
                    .preferredColorScheme(settings.appearanceMode.colorScheme)
                    .tint(settings.color(for: .buttonColor))
            }
        }
        .defaultSize(width: 1100, height: 780)

        // A task's sub-tasks / notes / tags, from the (i) button on a project's task row — its own,
        // larger window; looks the task up live in `paperStore`.
        WindowGroup(id: "task-detail", for: TaskWindowTarget.self) { $target in
            if let target {
                TaskDetailWindow(target: target)
                    .environmentObject(paperStore)
                    .environmentObject(taskTagStore)
                    .environmentObject(settings)
                    .preferredColorScheme(settings.appearanceMode.colorScheme)
                    .tint(settings.color(for: .buttonColor))
            }
        }
        .defaultSize(width: 600, height: 720)

        // The CV AutoFill panel's own "Setting" button — deliberately a separate window, not a tab
        // in Maziar's regular Settings, matching the original browser extension's own separate
        // Options page (see `CVAutofillSettingsWindow`'s own doc comment).
        WindowGroup(id: "cv-autofill-settings") {
            CVAutofillSettingsWindow()
                .environmentObject(cvAutofillStore)
                .environmentObject(aiSettings)
                .preferredColorScheme(settings.appearanceMode.colorScheme)
                .tint(settings.color(for: .buttonColor))
        }
        .defaultSize(width: 520, height: 660)

        // The CV AutoFill panel's own "Ask ChatGPT"/"Ask Claude" button — a small embedded browser
        // window, same shape as `account-signin` above.
        WindowGroup(id: "cv-autofill-ask-ai") {
            CustomWebPageView(page: CustomWebPage(name: cvAutofillStore.askAITarget.buttonLabel, urlString: cvAutofillStore.askAITarget.urlString))
                .preferredColorScheme(settings.appearanceMode.colorScheme)
                .tint(settings.color(for: .buttonColor))
        }
        .defaultSize(width: 480, height: 640)
    }
}
