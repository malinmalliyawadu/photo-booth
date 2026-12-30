import BoothKit
import Foundation

/// The booth's API, the same one the web kiosk uses.
nonisolated struct BoothClient: Sendable {
  let base: URL
  private let session: URLSession
  private let events: URLSession

  /// What the booth said no with, in words a guest may read.
  struct Refusal: LocalizedError {
    let status: Int
    let message: String
    var errorDescription: String? { message }
  }

  static let unreachable = "Couldn’t reach the booth. Try again in a moment."

  init(base: URL) {
    self.base = base
    let commands = URLSessionConfiguration.ephemeral
    commands.timeoutIntervalForRequest = 20
    commands.requestCachePolicy = .reloadIgnoringLocalCacheData
    session = URLSession(configuration: commands)
    // The booth sends a keep-alive every 15 seconds; two missed is a dead connection.
    let stream = URLSessionConfiguration.ephemeral
    stream.timeoutIntervalForRequest = 35
    stream.requestCachePolicy = .reloadIgnoringLocalCacheData
    events = URLSession(configuration: stream)
  }

  func url(_ path: String) -> URL? { URL(string: path, relativeTo: base)?.absoluteURL }

  func snapshot() async throws -> Snapshot { try Snapshot.decode(await send("GET", "/api/snapshot")) }

  /// Every snapshot the booth sends, until the connection drops.
  func snapshots() -> AsyncThrowingStream<Snapshot, any Error> {
    AsyncThrowingStream(bufferingPolicy: .bufferingNewest(1)) { continuation in
      guard let url = url("/api/events") else {
        continuation.finish(throwing: URLError(.badURL))
        return
      }
      var request = URLRequest(url: url)
      request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
      let task = events.dataTask(with: request)
      // Its own delegate, for the bytes as they come: `bytes(for:).lines`
      // drops the blank lines that end an event.
      task.delegate = EventReader(continuation)
      continuation.onTermination = { _ in task.cancel() }
      task.resume()
    }
  }

  @discardableResult
  func post(_ path: String, _ body: (any Encodable & Sendable)? = nil) async throws -> Data {
    try await send("POST", path, body: body.map { try JSONEncoder().encode($0) }, type: body == nil ? nil : "application/json")
  }

  func reportCamera(status: String, detail: String) async throws {
    try await send("PUT", "/api/kiosk/camera", body: JSONEncoder().encode(["status": status, "detail": String(detail.prefix(200))]), type: "application/json")
  }

  func sendShot(_ jpeg: Data, faces: [Face]?, session id: String, shot: Int) async throws {
    var headers: [String: String] = [:]
    if let faces { headers[Catalogue.shared.facesHeader] = facesHeader(faces) }
    try await send("PUT", "/api/sessions/\(id)/shots/\(shot)", body: jpeg, type: "image/jpeg", headers: headers)
  }

  func prints() async throws -> [EveningPrint] {
    struct Prints: Decodable { let prints: [EveningPrint] }
    return try JSONDecoder.booth.decode(Prints.self, from: await send("GET", "/api/kiosk/prints")).prints
  }

  /// Whose code this is. No answer is not a no: the gallery settles it later.
  func guest(_ code: String) async -> GuestTag.Status {
    struct Answer: Decodable { let status: String, name: String? }
    guard let data = try? await post("/api/kiosk/guest", ["code": code]), let answer = try? JSONDecoder().decode(Answer.self, from: data) else { return .unavailable }
    switch (answer.status, answer.name) {
    case ("known", let name?): return .known(name)
    case ("unknown", _): return .unknown
    default: return .unavailable
    }
  }

  @discardableResult
  private func send(_ method: String, _ path: String, body: Data? = nil, type: String? = nil, headers: [String: String] = [:]) async throws -> Data {
    guard let url = url(path) else { throw URLError(.badURL) }
    var request = URLRequest(url: url)
    request.httpMethod = method
    request.httpBody = body
    if let type { request.setValue(type, forHTTPHeaderField: "Content-Type") }
    for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
    let (data, response) = try await session.data(for: request)
    let status = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard (200..<300).contains(status) else {
      struct Problem: Decodable { let error: String }
      throw Refusal(status: status, message: (try? JSONDecoder().decode(Problem.self, from: data))?.error ?? Self.unreachable)
    }
    return data
  }
}

/// Turns one event stream's bytes into snapshots. URLSession calls it on its own serial queue.
private nonisolated final class EventReader: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private let continuation: AsyncThrowingStream<Snapshot, any Error>.Continuation
  private var parser = EventParser()

  init(_ continuation: AsyncThrowingStream<Snapshot, any Error>.Continuation) { self.continuation = continuation }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse) async -> URLSession.ResponseDisposition {
    (response as? HTTPURLResponse)?.statusCode == 200 ? .allow : .cancel
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    do {
      for event in parser.feed(data) where event.name == "state" { continuation.yield(try Snapshot.decode(event.data)) }
    } catch {
      continuation.finish(throwing: error)
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
    continuation.finish(throwing: error ?? URLError(.networkConnectionLost))
  }
}
