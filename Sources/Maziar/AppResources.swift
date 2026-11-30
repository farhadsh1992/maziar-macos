import Foundation

/// The bundle holding Maziar's packaged resources (Logo.png, CVAutoFillLogo.png, Templates).
///
/// Use this instead of SwiftPM's `Bundle.module`. For an executable target, the generated
/// `Bundle.module` only checks `Maziar.app/Maziar_Maziar.bundle` (the app root, where
/// `build_app.sh` does not put it) and then the absolute `.build` folder the binary was compiled
/// in. The in-app updater compiles in a temporary folder and deletes it afterwards, so in an
/// installed app neither path exists and `Bundle.module` calls `fatalError`, crashing on launch.
/// This looks in `Contents/Resources` first and never crashes.
enum AppResources {
    static let bundleName = "Maziar_Maziar.bundle"

    static let bundle: Bundle = {
        var candidates: [URL] = []
        if let resources = Bundle.main.resourceURL {
            candidates.append(resources.appendingPathComponent(bundleName))
        }
        candidates.append(Bundle.main.bundleURL.appendingPathComponent(bundleName))
        if let exe = Bundle.main.executableURL?.deletingLastPathComponent() {
            // `swift run` / `.build/<config>/Maziar` puts the bundle next to the executable.
            candidates.append(exe.appendingPathComponent(bundleName))
        }
        for url in candidates {
            if let bundle = Bundle(url: url) { return bundle }
        }
        return Bundle.main
    }()

    static func url(forResource name: String, withExtension ext: String, subdirectory: String? = nil) -> URL? {
        bundle.url(forResource: name, withExtension: ext, subdirectory: subdirectory)
    }
}
