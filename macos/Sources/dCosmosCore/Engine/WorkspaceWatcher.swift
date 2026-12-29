import Foundation
#if os(macOS)
import CoreServices
#endif

/// Zero-polling kernel FSEvents watcher with 200ms DispatchWorkItem coalescing on QoS `.utility`.
public final class WorkspaceWatcher {
    private let repoURL: URL
    private let onBatchPaths: ([String]) -> Void
    private let queue = DispatchQueue(label: "dev.dcosmos.watcher", qos: .utility)
    private var pendingWorkItem: DispatchWorkItem?
    private var pendingChangedPaths: [String] = []
    private var pendingChangedSet: Set<String> = []
    #if os(macOS)
    private var stream: FSEventStreamRef?
    #endif

    public init(repoURL: URL, onBatchPaths: @escaping ([String]) -> Void) {
        self.repoURL = repoURL
        self.onBatchPaths = onBatchPaths
    }

    public convenience init(repoURL: URL, onBatch: @escaping () -> Void) {
        self.init(repoURL: repoURL, onBatchPaths: { _ in onBatch() })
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
            let rootPrefix = watcher.repoURL.standardizedFileURL.path
            var relevantRelPaths: [String] = []
            var seen = Set<String>()
            for idx in 0..<count {
                let raw = rawPaths[idx]
                if WorkspaceWatcher.shouldIgnorePath(raw) { continue }
                let rel: String
                if raw.hasPrefix(rootPrefix) {
                    rel = String(raw.dropFirst(rootPrefix.count)).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                } else {
                    rel = raw.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
                }
                if !rel.isEmpty && seen.insert(rel).inserted {
                    relevantRelPaths.append(rel)
                }
            }
            if !relevantRelPaths.isEmpty || count == 0 {
                watcher.scheduleCoalescedRefresh(changedPaths: relevantRelPaths)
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

    public func scheduleCoalescedRefresh(changedPaths: [String] = []) {
        for p in changedPaths where pendingChangedSet.insert(p).inserted {
            pendingChangedPaths.append(p)
        }
        pendingWorkItem?.cancel()
        let item = DispatchWorkItem { [weak self] in
            guard let self else { return }
            let paths = self.pendingChangedPaths
            self.pendingChangedPaths.removeAll()
            self.pendingChangedSet.removeAll()
            self.onBatchPaths(paths)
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
