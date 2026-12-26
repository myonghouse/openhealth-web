import Foundation
import OpenHealth
import XCTest

final class ImagingTests: XCTestCase {
    func testRenderAndClear() async throws {
        let session = try ImagingSession()
        let catalog = try await session.execute(#"{"op":"demo"}"#)
        XCTAssertTrue(String(decoding: catalog, as: UTF8.self).contains(#""stack":true"#))
        let image = try await session.execute(#"{"op":"render","plane":"axial","index":80,"center":50,"width":400}"#)
        XCTAssertEqual(image.count, 224 * 176 * 4)
        _ = try await session.execute(#"{"op":"clear"}"#)
        do {
            _ = try await session.execute(#"{"op":"stats"}"#)
            XCTFail("Cleared session still contained data")
        } catch ImagingError.response(let code) { XCTAssertEqual(code, "empty") }
    }
}

extension ImagingTests {
    func testAtlasGeometry() async throws {
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }
        let file = root.appendingPathComponent("public/atlas/z-anatomy-musculoskeletal.glb")
        let session = try ImagingSession()
        let geometry = try await session.anatomy(glb: Data(contentsOf: file, options: .mappedIfSafe))
        XCTAssertEqual(Set(geometry.parts.map(\.node)).count, 960)
        XCTAssertEqual(geometry.indices.count / 12, 3_025_586)
        XCTAssertTrue(geometry.parts.contains { $0.layer == 0 })
        XCTAssertTrue(geometry.parts.contains { $0.layer == 1 })
        XCTAssertEqual(geometry.vertices.count % AnatomyGeometry.stride, 0)
    }
}

extension ImagingTests {
    func testLongitudinalReview() async throws {
        let session = try ImagingSession()
        _ = try await session.execute(#"{"op":"demo"}"#)
        let region = #"{"shape":"ellipse","points":[[55,88],[83,124]],"first":79,"last":81}"#
        func command(_ operation: String, _ series: Int) -> String {
            #"""
            {"op":"\#(operation)","series":\#(series),"index":80,"region":\#(region),
             "threshold":-100,"upper":200,"size":112,"center":-500,"width":1600,
             "mode":"deviation","opacity":0.7}
            """#
        }
        var counts: [Int] = []
        for series in 0...1 {
            let data = try await session.execute(command("profile", series))
            let profile = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
            let frames = try XCTUnwrap(profile["frames"] as? [[String: Any]])
            XCTAssertEqual(frames.compactMap { $0["index"] as? Int }, [79, 80, 81])
            counts.append(try XCTUnwrap(profile["selected"] as? Int))
            let frame = try await session.execute(command("review", series))
            XCTAssertEqual(frame.count, 112 * 88 * 4)
        }
        XCTAssertGreaterThan(counts[0], counts[1])
        XCTAssertGreaterThan(counts[1], 0)
        let volume = try await session.execute(command("roi3d", 0))
        XCTAssertEqual(volume.count, 112 * 112 * 4)
        let surface = try await session.execute(command("roi_stl", 0))
        XCTAssertGreaterThan(surface.count, 84)
        XCTAssertEqual((surface.count - 84) % 50, 0)
    }
}

extension ImagingTests {
    func testMultimodalRendering() async throws {
        let session = try ImagingSession()
        _ = try await session.execute(#"{"op":"modalities"}"#)
        let sample = try await session.execute(#"{"op":"measure","plane":"axial","index":80,"peer":1,"points":[[67,104]]}"#)
        let point = try XCTUnwrap(JSONSerialization.jsonObject(with: sample) as? [String: Any])
        XCTAssertEqual(point["pairedUnit"] as? String, "SUV BW")
        XCTAssertEqual(try XCTUnwrap(point["pairedValue"] as? Double), 7.7031, accuracy: 0.01)
        let fusion = try await session.execute(#"{"op":"render","plane":"axial","index":80,"peer":1,"center":-500,"width":1600,"floor":0,"ceiling":8,"blend":0.8}"#)
        XCTAssertEqual(fusion.count, 224 * 176 * 4)
        let pixel = 4 * (104 * 224 + 67)
        XCTAssertGreaterThan(fusion[pixel], fusion[pixel + 2])
        let xray = try await session.execute(#"{"op":"render","series":2,"plane":"axial","center":0.5,"width":1,"sharpen":1}"#)
        XCTAssertEqual(xray.count, 224 * 160 * 4)
        let mra = try await session.execute(#"{"op":"render","series":3,"plane":"axial","index":40,"radius":8,"projection":"max","center":450,"width":900}"#)
        XCTAssertEqual(mra.count, 160 * 160 * 4)
        XCTAssertGreaterThan(mra[4 * (80 * 160 + 80)], 180)
        do {
            _ = try await session.execute(#"{"op":"render","plane":"axial","peer":4,"width":1}"#)
            XCTFail("Unrelated geometry should not be fused")
        } catch ImagingError.response(let code) { XCTAssertEqual(code, "registration") }
    }
}

extension ImagingTests {
    func testAtlasMultiMaterialFocusAndLaterality() async throws {
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }
        let file = root.appendingPathComponent("public/atlas/z-anatomy-musculoskeletal.glb")
        let session = try ImagingSession()
        let atlas = try await session.anatomy(glb: Data(contentsOf: file, options: .mappedIfSafe))
        let all = atlas.structures(visibleLayers: Set(0...5))
        XCTAssertEqual(all.count, 960)
        let left = try XCTUnwrap(all.first { $0.name == "Long head of biceps brachii.l" })
        let right = try XCTUnwrap(all.first { $0.name == "Long head of biceps brachii.r" })
        XCTAssertGreaterThan(left.center.x, 0)
        XCTAssertLessThan(right.center.x, 0)
        XCTAssertEqual(left.layers, Set([1, 3]))
        let muscle = try XCTUnwrap(atlas.structures(visibleLayers: [1]).first { $0.node == left.node })
        XCTAssertGreaterThan(left.size, muscle.size)
        XCTAssertFalse(atlas.structures(visibleLayers: [0, 2]).contains { $0.node == left.node })
    }
}

extension ImagingTests {
    func testMaskRoundTripAndClear() async throws {
        let session = try ImagingSession()
        _ = try await session.execute(#"{"op":"demo"}"#)
        let stride = 224 * 176
        var mask = Data(repeating: 0, count: stride * 160)
        mask[80 * stride + 42] = 1
        try await session.setSegmentation(mask, series: 0)
        let frame = try await session.segmentation(series: 0, slices: 80...80)
        XCTAssertEqual(frame, mask.subdata(in: 80 * stride ..< 81 * stride))
        let full = try await session.segmentation(series: 0)
        XCTAssertEqual(full, mask)
        try await session.clearSegmentation(series: 0)
        do {
            _ = try await session.segmentation(series: 0)
            XCTFail("Cleared mask was retained")
        } catch ImagingError.response(let code) { XCTAssertEqual(code, "mask") }
    }
}
