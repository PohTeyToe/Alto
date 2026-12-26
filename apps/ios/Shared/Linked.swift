import Foundation

/// Which of Alto's pages a link may open, Home aside (workers/dashboard/src/main.tsx), in Alto here and in the chat app.
/// Any app and any site can send one, and it opens signed in, so what does something by its address alone (the API,
/// sign-ins, consent, Settings) is not here.
nonisolated enum Linked {
  private static let pages: Set<String> = ["a", "f", "apps", "library", "trash", "explore", "privacy", "terms", "docs", "chat", "agents"]

  /// Whether this address, one of Alto's own, is such a page. Two parsers read "/a/%2e%2e/api" in two ways, so an encoded
  /// dot or slash is refused.
  static func has(_ page: URL) -> Bool {
    let path = page.path(percentEncoded: true).lowercased()
    guard !["\\", "%5c", "%2f", "%2e", "//"].contains(where: path.contains) else { return false }
    let parts = path.split(separator: "/").map(String.init)
    return !parts.contains("..") && !parts.contains(".") && (parts.first.map(pages.contains) ?? true)
  }
}
