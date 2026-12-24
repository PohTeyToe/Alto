import AuthenticationServices
import SwiftUI

@main
struct AltoChatApp: App {
  @State private var model = AppModel()

  var body: some Scene {
    WindowGroup { RootView().environment(model).tint(.primary) }
  }
}

struct RootView: View {
  @Environment(AppModel.self) private var model
  @Environment(\.scenePhase) private var phase

  var body: some View {
    Group {
      switch model.access {
      case .loading: Color(.systemBackground).ignoresSafeArea()
      case .signedOut: SignInView()
      case .unreachable(let trouble): OfflineView(trouble: trouble) { await model.start() }
      case .signedIn: MainView()
      }
    }
    .task { await model.start() }
    .onChange(of: phase) { _, now in
      if now == .active, case .signedIn = model.access { Task { await model.refresh() } }
    }
  }
}

struct MainView: View {
  @Environment(AppModel.self) private var model
  @Environment(\.scenePhase) private var phase

  var body: some View {
    TabView {
      Tab("Chat", systemImage: "bubble.left") { ChatTab() }
      Tab("Apps", systemImage: "square.grid.2x2") { AppsTab() }
    }
    // The list of chats and what each agent is doing, while the app is in front.
    .task(id: phase) {
      while phase == .active, !Task.isCancelled {
        try? await Task.sleep(for: .seconds(10))
        await model.refresh()
      }
    }
  }
}

struct SignInView: View {
  @Environment(AppModel.self) private var model
  @Environment(\.webAuthenticationSession) private var sheet
  @State private var busy = false
  @State private var code = ""

  var body: some View {
    @Bindable var model = model
    VStack(spacing: 12) {
      Spacer()
      Text(AppModel.name).font(.largeTitle.weight(.semibold))
      Text("Chat with your agents, and open the files they work on.")
        .foregroundStyle(.secondary)
        .multilineTextAlignment(.center)
      Spacer()
      if let error = model.signInError { Text(error).font(.footnote).foregroundStyle(.red).multilineTextAlignment(.center) }
      Button {
        busy = true
        Task {
          await model.signIn(with: sheet)
          busy = false
        }
      } label: {
        Text("Sign in with Alto").frame(maxWidth: .infinity).foregroundStyle(Color(.systemBackground))
      }
      .buttonStyle(.glassProminent)
      .controlSize(.extraLarge)
      .disabled(busy)
      Link("Privacy", destination: AltoServer.shared.origin.appending(path: "privacy")).font(.footnote).foregroundStyle(.secondary).padding(.top, 4)
    }
    .padding(24)
    .alert("Code from the sign-in", isPresented: $model.asksCode) {
      TextField("Paste the code", text: $code)
      Button("Sign in") { Task { await model.finish(code) } }
      Button("Cancel", role: .cancel) {}
    }
  }
}

struct OfflineView: View {
  var trouble = Trouble.offline
  let retry: () async -> Void
  @State private var busy = false

  var body: some View {
    ContentUnavailableView {
      if trouble == .offline { Label("Can't reach Alto", systemImage: "wifi.slash") } else { Label("Alto isn't answering", systemImage: "exclamationmark.triangle") }
    } description: {
      Text(trouble == .offline ? "Check your internet connection, then try again." : "Try again in a moment.")
    } actions: {
      Button("Try again") {
        busy = true
        Task {
          await retry()
          busy = false
        }
      }
      .buttonStyle(.bordered)
      .disabled(busy)
    }
  }
}
