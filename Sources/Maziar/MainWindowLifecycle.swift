import SwiftUI
import AppKit

/// Maziar is the "mother" window: closing it closes the whole app — every other window (Numenor
/// editor and PDF windows, paper reader, notes…) goes with it, and the Numenor server stops
/// (`NumenorServer` listens for `willTerminate`). With several main windows open (File → New
/// Window), only closing the last one quits.
struct MainWindowLifecycle: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView { Tracker() }
    func updateNSView(_ nsView: NSView, context: Context) {}

    private final class Tracker: NSView {
        private static var mainWindows: [ObjectIdentifier: () -> NSWindow?] = [:]
        private weak var tracked: NSWindow?
        private var token: NSObjectProtocol?

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            guard let window, window !== tracked else { return }
            if let token { NotificationCenter.default.removeObserver(token) }
            if let tracked { Self.mainWindows[ObjectIdentifier(tracked)] = nil }
            tracked = window
            let key = ObjectIdentifier(window)
            Self.mainWindows[key] = { [weak window] in window }
            token = NotificationCenter.default.addObserver(
                forName: NSWindow.willCloseNotification, object: window, queue: .main
            ) { _ in
                Self.mainWindows[key] = nil
                let others = Self.mainWindows.values.compactMap { $0() }.filter { $0.isVisible || $0.isMiniaturized }
                guard others.isEmpty else { return }
                DispatchQueue.main.async { NSApp.terminate(nil) }
            }
        }

        deinit {
            if let token { NotificationCenter.default.removeObserver(token) }
        }
    }
}
