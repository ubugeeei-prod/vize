import Foundation

/// JSON.parse preserves arbitrary own keys, including the object-literal __proto__ special case.
func nativeBootstrapScript(_ bootstrap: [String: String]) throws -> String {
  let data = try JSONSerialization.data(withJSONObject: bootstrap, options: [.sortedKeys])
  let json = String(decoding: data, as: UTF8.self)
  let argument = try JSONSerialization.data(withJSONObject: [json], options: [])
  return "globalThis.__VIZE_NATIVE_BOOT__ = JSON.parse(\(String(decoding: argument, as: UTF8.self))[0]);"
}
