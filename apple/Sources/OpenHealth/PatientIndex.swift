import COpenHealthCore
import Foundation

public struct PatientSummary: Decodable, Sendable {
    public let id, name, identifier, birth, gender: String
    public let active: Bool?
}

public struct PatientPage: Decodable, Sendable {
    public let rows: [PatientSummary]
    public let count, loaded, total: Int
}

public struct PatientDetail: Decodable, Sendable {
    public struct Identifier: Decodable, Sendable {
        public let system, value: String
    }
    public let row: PatientSummary
    public let identifiers: [Identifier]
    public let address, updated, json: String
    public let phone: String?
}

public enum PatientField: String, Sendable { case name, identifier, id }
public enum PatientError: Error { case bridge, response(String) }

/// Use one actor per authorized session. Discard the actor or clear it at logout.
public actor PatientIndex {
    private let handle: OpaquePointer
    public init() throws {
        guard let pointer = oh_index_new() else { throw PatientError.bridge }
        handle = pointer
    }
    deinit { oh_index_free(handle) }

    private struct Reply<T: Decodable>: Decodable {
        let error: String?
        let data: T?
    }
    private struct Load: Decodable { let loaded: Int }
    private struct Empty: Decodable {}

    private func run<T: Decodable>(_ type: T.Type, _ command: [String: Any], _ body: Data = Data()) throws -> T? {
        let request = String(decoding: try JSONSerialization.data(withJSONObject: command), as: UTF8.self)
        let result = body.withUnsafeBytes { raw in
            request.withCString { oh_execute(handle, $0, raw.bindMemory(to: UInt8.self).baseAddress, raw.count) }
        }
        guard let result else { throw PatientError.bridge }
        defer { oh_string_free(result) }
        let reply = try JSONDecoder().decode(Reply<T>.self, from: Data(String(cString: result).utf8))
        if let error = reply.error { throw PatientError.response(error) }
        return reply.data
    }

    @discardableResult public func load(_ bundle: Data) throws -> Int {
        guard let result = try run(Load.self, ["op": "load"], bundle) else { throw PatientError.bridge }
        return result.loaded
    }

    public func page(field: PatientField = .name, query: String = "", offset: Int = 0,
                     limit: Int = 25, descending: Bool = false) throws -> PatientPage {
        guard let page = try run(PatientPage.self, ["op": "page", "field": field.rawValue, "query": query,
            "offset": offset, "limit": limit, "descending": descending]) else { throw PatientError.bridge }
        return page
    }

    public func detail(id: String, response: Data? = nil) throws -> PatientDetail {
        guard let detail = try run(PatientDetail.self, ["op": response == nil ? "detail" : "inspect",
            "id": id], response ?? Data()) else { throw PatientError.bridge }
        return detail
    }

    public func clear() throws { _ = try run(Empty.self, ["op": "clear"]) }
}
