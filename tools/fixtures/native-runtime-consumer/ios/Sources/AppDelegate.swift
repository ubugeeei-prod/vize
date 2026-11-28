import UIKit
import VizeNativeRuntime

/// Application-owned lifecycle; the host implementation is an installed Swift package.
@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
  func application(
    _ application: UIApplication,
    configurationForConnecting connectingSceneSession: UISceneSession,
    options: UIScene.ConnectionOptions
  ) -> UISceneConfiguration {
    let configuration = UISceneConfiguration(
      name: "Native Host", sessionRole: connectingSceneSession.role)
    configuration.delegateClass = SceneDelegate.self
    return configuration
  }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
  var window: UIWindow?

  func scene(
    _ scene: UIScene, willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else { return }
    let window = UIWindow(windowScene: windowScene)
    let environment = ProcessInfo.processInfo.environment
    window.rootViewController = NativeHostViewController(
      resourceBundle: .main,
      bootstrap: ["scenario": environment["VIZE_NATIVE_SCENARIO"] ?? "counter",
        "__proto__": "own value", "unicode": "quotes \" \\ \n \u{2028} \u{2029} 日本語"],
      developmentURL: environment["VIZE_NATIVE_DEV_URL"])
    window.makeKeyAndVisible()
    self.window = window
  }
}
