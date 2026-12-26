import Foundation
import OpenHealth
import XCTest

final class PatientIndexTests: XCTestCase {
    func testRoundTrip() async throws {
        let index = try PatientIndex()
        let patient = #"{"resourceType":"Patient","id":"test-1","name":[{"text":"예시"}]}"#
        let bundle = #"{"resourceType":"Bundle","type":"searchset","entry":[{"resource":\#(patient)}]}"#
        try await index.load(Data(bundle.utf8))
        let page = try await index.page(query: "예")
        XCTAssertEqual(page.rows.first?.id, "test-1")
        let detail = try await index.detail(id: "test-1")
        XCTAssertEqual(detail.row.name, "예시")
        try await index.clear()
        let empty = try await index.page()
        XCTAssertEqual(empty.count, 0)
        do {
            _ = try await index.detail(id: "different", response: Data(patient.utf8))
            XCTFail("Mismatched ID accepted")
        } catch PatientError.response(let code) {
            XCTAssertEqual(code, "id_mismatch")
        }
    }
}
