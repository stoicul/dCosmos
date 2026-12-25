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

    public static func shouldIgnorePath(_ path: String) -> Bool {
        if path.hasSuffix(".tmp") || path.hasSuffix(".lock") {
            return true
        }
        let components = path.split(separator: "/")
        for comp in components {
            switch comp {
            case "node_modules", "target", "dist", "build", ".astro", ".next", ".turbo", ".build", ".dcosmos":
                return true
            case ".git":
                let name = components.last.map(String.init) ?? ""
                if name != "agent-intents.jsonl" && name != "HEAD" && name != "index" {
                    return true
                }
            default:
                continue
            }
        }
        return false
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
        let callback: FSEventStreamCallback = { _, info, numEvents, eventPaths, _, _ in
            guard let info = info else { return }
            let watcher = Unmanaged<WorkspaceWatcher>.fromOpaque(info).takeUnretainedValue()
            let rawPaths = unsafeBitCast(eventPaths, to: NSArray.self) as? [String] ?? []
            let count = min(numEvents, rawPaths.count)
            let hasRelevant = (0..<count).contains { idx in
                !WorkspaceWatcher.shouldIgnorePath(rawPaths[idx])
            }
            if hasRelevant || count == 0 {
                watcher.scheduleCoalescedRefresh()
            }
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
