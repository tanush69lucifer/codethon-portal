import Flutter
import UIKit

// Lock = Guided Access. iOS does not let a normal App Store app lock the phone by
// itself, so:
//  * on supervised (school/MDM) iPads/iPhones, requestGuidedAccessSession starts it;
//  * everywhere else the candidate triple-clicks the side button -> Start, and we
//    only read UIAccessibility.isGuidedAccessEnabled. Turning it off mid-test is
//    reported to the portal as an unlock.
// Apple's exam-mode API (Automatic Assessment Configuration) is stronger but needs
// an entitlement from Apple; this works without asking anyone.
@main
@objc class AppDelegate: FlutterAppDelegate {
  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    GeneratedPluginRegistrant.register(with: self)
    // Registrar instead of window.rootViewController: works with both the classic
    // and the newer scene-based Flutter iOS templates.
    let registrar = self.registrar(forPlugin: "CodezisLock")!
    let channel = FlutterMethodChannel(name: "codezis/lock", binaryMessenger: registrar.messenger())
    channel.setMethodCallHandler { call, result in
      switch call.method {
      case "start":
        if UIAccessibility.isGuidedAccessEnabled {
          result(true)
          return
        }
        UIAccessibility.requestGuidedAccessSession(enabled: true) { ok in
          DispatchQueue.main.async { result(ok) }
        }
      case "stop":
        // Only works on supervised devices; otherwise the user ends it with the passcode.
        UIAccessibility.requestGuidedAccessSession(enabled: false) { _ in
          DispatchQueue.main.async { result(nil) }
        }
      case "isLocked":
        result(UIAccessibility.isGuidedAccessEnabled)
      default:
        result(FlutterMethodNotImplemented)
      }
    }
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }
}
