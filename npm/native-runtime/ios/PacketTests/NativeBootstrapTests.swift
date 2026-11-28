import JavaScriptCore
import XCTest
@testable import VizeNativeRuntime

final class NativeBootstrapTests: XCTestCase {
  func testStructuredBootstrapPreservesArbitraryKeysAndUnicode() throws {
    let context = try XCTUnwrap(JSContext())
    let expected = ["__proto__": "own value", "scenario": "quotes \" \\ \n \u{2028} \u{2029} 日本語"]
    context.evaluateScript(try nativeBootstrapScript(expected))
    XCTAssertNil(context.exception)
    let actual = context.evaluateScript("JSON.stringify(globalThis.__VIZE_NATIVE_BOOT__)")?.toString()
    let data = try XCTUnwrap(actual?.data(using: .utf8))
    let decoded = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: String])
    XCTAssertEqual(decoded, expected)
    XCTAssertEqual(context.evaluateScript("Object.hasOwn(globalThis.__VIZE_NATIVE_BOOT__, '__proto__')")?.toBool(), true)
  }
}
