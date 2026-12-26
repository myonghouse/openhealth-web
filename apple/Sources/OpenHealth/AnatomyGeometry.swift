import Foundation

/// CPU buffers for an indexed triangle renderer. The byte layout matches the WebGL atlas.
public struct AnatomyGeometry: Sendable {
    public struct Part: Decodable, Sendable {
        public let name, material: String
        public let node, layer, first, count: Int
        public let center, min, max: [Float]
        public let size: Float
    }
    private struct Header: Decodable {
        let vertices: Int
        let parts: [Part]
    }
    public static let stride = 20
    public let parts: [Part]
    /// Packed float3, normalized char4, uint part index.
    public let vertices: Data
    /// Little-endian UInt32 triangle indices. Part.first and .count refer to indices.
    public let indices: Data

    init(buffer: Data) throws {
        guard buffer.count >= 4 else { throw ImagingError.bridge }
        let length = buffer.withUnsafeBytes {
            Int(UInt32(littleEndian: $0.loadUnaligned(as: UInt32.self)))
        }
        let start = (length + 7) & ~3
        guard start <= buffer.count else { throw ImagingError.bridge }
        let header = try JSONDecoder().decode(Header.self, from: buffer[4..<(4 + length)])
        guard header.vertices > 0, header.vertices % Self.stride == 0,
              header.vertices <= buffer.count - start else { throw ImagingError.bridge }
        let split = start + header.vertices
        let indexCount = (buffer.count - split) / 4
        guard (buffer.count - split) % 12 == 0,
              !header.parts.isEmpty, header.parts.allSatisfy({ part in
                  part.first >= 0 && part.first <= indexCount &&
                  part.count > 0 && part.count <= indexCount - part.first &&
                  part.count % 3 == 0 && part.first % 3 == 0 &&
                  (0...5).contains(part.layer) && part.center.count == 3 &&
                  part.min.count == 3 && part.max.count == 3 &&
                  part.size.isFinite && part.size >= 0 &&
                  (0..<3).allSatisfy { part.min[$0] <= part.center[$0] && part.center[$0] <= part.max[$0] }
              }) else { throw ImagingError.bridge }
        parts = header.parts
        vertices = buffer.subdata(in: start..<split)
        indices = buffer.subdata(in: split..<buffer.count)
    }
}

extension ImagingSession {
    /// Accepts the OpenHealth Z-Anatomy reference GLB layout.
    public func anatomy(glb: Data) throws -> AnatomyGeometry {
        try AnatomyGeometry(buffer: execute(#"{"op":"anatomy"}"#, bytes: glb))
    }
}

extension AnatomyGeometry {
    /// A node can include multiple visible materials, e.g. both muscle and tendon.
    public struct Structure: Sendable {
        public let node: Int
        public let name: String
        public let layers: Set<Int>
        public let center: SIMD3<Float>
        public let size: Float
    }

    public func structures(visibleLayers: Set<Int>) -> [Structure] {
        let visible = parts.filter { visibleLayers.contains($0.layer) }
        return Dictionary(grouping: visible, by: \.node).values.map { group in
            var low = SIMD3<Float>(repeating: .infinity)
            var high = SIMD3<Float>(repeating: -.infinity)
            for part in group {
                for i in 0..<3 {
                    low[i] = Swift.min(low[i], part.min[i])
                    high[i] = Swift.max(high[i], part.max[i])
                }
            }
            return Structure(node: group[0].node, name: group[0].name,
                             layers: Set(group.map(\.layer)),
                             center: low * 0.5 + high * 0.5, size: (high - low).max())
        }.sorted { $0.node < $1.node }
    }
}
