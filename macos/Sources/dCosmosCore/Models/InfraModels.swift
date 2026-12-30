import Foundation

/// Where a system component was found. Never carries configuration values.
public struct InfraEvidence: Codable, Equatable {
    public var repoPath: String
    /// Path relative to `repoPath`.
    public var file: String
    public var line: Int
    public var note: String
}

/// A deployable or buildable part of the workspace.
public struct InfraUnit: Codable, Identifiable, Equatable {
    public var id: String
    public var name: String
    public var repoPath: String
    /// Folder inside `repoPath`, when the unit is not the whole project.
    public var scopePath: String?
    /// "web" | "mobile" | "desktop" | "api" | "worker" | "cli" | "service" | "library"
    public var kind: String
    public var runtime: String
    public var zone: ExecutionZone
}

/// A database, queue, bucket, cloud service or SaaS that the workspace declares or uses.
public struct InfraComponent: Codable, Identifiable, Equatable {
    public var id: String
    public var name: String
    public var tech: String
    /// "database" | "cache" | "storage" | "search" | "queue" | "topic" | "stream" | "cron" | "compute"
    /// | "gateway" | "cdn" | "email" | "auth" | "ai" | "payment" | "monitoring" | "secrets" | "ci" | "external"
    public var kind: String
    public var provider: String
    public var zone: ExecutionZone
    /// True when a config or infrastructure file declares it, false when only code uses it.
    public var declared: Bool
    public var facts: [String]
    /// Tables, collections or workflows that live in this component.
    public var items: [String]
    public var evidence: [InfraEvidence]
}

public struct InfraLink: Codable, Identifiable, Equatable {
    public var id: String
    public var from: String
    public var to: String
    public var label: String
    /// "flow" | "async"
    public var kind: String
}

/// The system as read from manifests, infrastructure files and code, without AI.
public struct SystemInventory: Codable, Equatable {
    public var units: [InfraUnit]
    public var components: [InfraComponent]
    public var links: [InfraLink]
    /// True when a repository was too large to read completely.
    public var truncated: Bool
}
