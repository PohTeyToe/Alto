import AuthenticationServices

/// Sign-in in the system's browser sheet, where the person is already signed in to Google and has their passkeys (Google
/// refuses to sign in inside an app's web view). It is the hand-off an Alto on the Home Screen uses
/// (workers/dashboard/handoff.ts): the sheet signs in and shows a code, and the person pastes it in the web view's page.
///
/// The code must not come back by an address of ours (alto://…): any app can open this sheet for a hand-off of its own
/// and catch that address, and would be signed in as the person. Only an https address Apple ties to this app
/// (Associated Domains) can carry it.
final class SignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
  private var session: ASWebAuthenticationSession?
  private let window: () -> UIWindow?

  init(window: @escaping () -> UIWindow?) { self.window = window }

  /// The hand-off's page from the address the shell opens "in Safari" (x-safari-https://…), if it is one.
  static func page(_ url: URL) -> URL? {
    let prefix = "x-safari-"
    guard url.absoluteString.hasPrefix(prefix), let page = URL(string: String(url.absoluteString.dropFirst(prefix.count))),
      Origin.owns(page), page.path() == "/api/auth/handoff/open"
    else { return nil }
    return page
  }

  /// Opens the sheet over the page that takes the code. The person closes it once they have copied the code.
  func open(_ page: URL) {
    session?.cancel()
    let session = ASWebAuthenticationSession(url: page, callbackURLScheme: nil) { @Sendable _, _ in }
    session.presentationContextProvider = self
    self.session = session
    session.start()
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { window() ?? ASPresentationAnchor() }
}
