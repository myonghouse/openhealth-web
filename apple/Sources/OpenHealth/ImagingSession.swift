import COpenHealthCore
import Foundation

public enum ImagingError: Error { case bridge, response(String) }

/// Owns a single in-memory study catalog. See the imaging command reference.
public actor ImagingSession {
    private let handle: OpaquePointer
    public init() throws {
        guard let handle = oh_imaging_new() else { throw ImagingError.bridge }
        self.handle = handle
    }
    deinit { oh_imaging_free(handle) }

    /// Returns binary data for render, video, review, roi3d, roi_stl, hu, segment_bytes, anatomy and stl. Other results are UTF-8 JSON.
    public func execute(_ command: String, bytes: Data = Data()) throws -> Data {
        guard !command.utf8.contains(0) else { throw ImagingError.bridge }
        var count = 0
        var error: UnsafeMutablePointer<CChar>?
        let result = command.withCString { request in
            bytes.withUnsafeBytes { buffer in
                oh_imaging_execute(handle, request, buffer.bindMemory(to: UInt8.self).baseAddress,
                                   buffer.count, &count, &error)
            }
        }
        if let error {
            defer { oh_string_free(error) }
            throw ImagingError.response(String(cString: error))
        }
        guard let result else { throw ImagingError.bridge }
        defer { oh_buffer_free(result, count) }
        return Data(bytes: result, count: count)
    }
}

extension ImagingSession {
    /// Replace this series' source-grid mask. Each byte is either zero or one, X fastest.
    public func setSegmentation(_ mask: Data, series: Int) throws {
        _ = try execute(#"{"op":"segment","series":\#(series)}"#, bytes: mask)
    }

    /// Return the whole mask or an inclusive range of source slices, without resampling.
    public func segmentation(series: Int, slices: ClosedRange<Int>? = nil) throws -> Data {
        if let range = slices {
            return try execute(#"{"op":"segment_bytes","series":\#(series),"start":\#(range.lowerBound),"end":\#(range.upperBound)}"#)
        }
        return try execute(#"{"op":"segment_bytes","series":\#(series)}"#)
    }

    public func clearSegmentation(series: Int) throws {
        _ = try execute(#"{"op":"clear_segment","series":\#(series)}"#)
    }
}
