import Foundation
#if os(macOS)
import CoreServices
#endif

/// Zero-polling kernel FSEvents watcher with 200ms DispatchWorkItem coalescing on QoS `.utility`.
public final class WorkspaceWatcher {
    private let repoURL: URL
    private let onBatch: () -> Void
    private let queue = DispatchQueue(label: "dev.dcosmos.watcher", qos: .utility)
    private var pendingWorkItem: DispatchWorkItem?
    #if os(macOS)
    private var stream: FSEventStreamRef?
    #endif

    public init(repoURL: URL, onBatch: @escaping () -> Void) {
        self.repoURL = repoURL
        self.onBatch = onBatch
    }

    public func start() {
        #if os(macOS)
        var context = FSEventStreamContext(
            version: 0,
            info: Unmanaged.passUnretained(self).toOpaque(),
            retain: nil,
            release: nil,
            copyDescription: nil
        )
        let paths = [repoURL.path] as CFArray
        let callback: FSEventStreamCallback = { _, info, _, _, _, _ in
            guard let info = info else { return }
            let watcher = Unmanaged<WorkspaceWatcher>.fromOpaque(info).takeUnretainedValue()
            watcher.scheduleCoalescedRefresh()
        }
        stream = FSEventStreamCreate(
            nil,
            callback,
            &context,
            paths,
            FSEventStreamEventId(kFSEventStreamEventIdSinceNow),
            0.15,
            FSEventStreamCreateFlags(kFSEventStreamCreateFlagFileEvents | kFSEventStreamCreateFlagUseCFTypes)
        )
        if let stream = stream {
            FSEventStreamSetDispatchQueue(stream, queue)
            FSEventStreamStart(stream)
        }
        #endif
    }

    public func scheduleCoalescedRefresh() {
        pendingWorkItem?.cancel()
        let item = DispatchWorkItem { [weak self] in
            self?.onBatch()
        }
        pendingWorkItem = item
        queue.asyncAfter(deadline: .now() + 0.2, execute: item)
    }

    public func stop() {
        pendingWorkItem?.cancel()
        #if os(macOS)
        if let stream = stream {
            FSEventStreamStop(stream)
            FSEventStreamInvalidate(stream)
            FSEventStreamRelease(stream)
            self.stream = nil
        }
        #endif
    }

    deinit {
        stop()
    }
}
