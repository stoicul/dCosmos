import Foundation

/// How data moves through the code of a workspace. Files, areas and projects are referred to by index.
public struct DataFlow: Codable, Equatable {
    public var projects: [FlowProject] = []
    public var areas: [FlowArea] = []
    public var files: [FlowFile] = []
    public var imports: [FlowImport] = []
    public var endpoints: [FlowEndpoint] = []
    public var calls: [FlowCall] = []
    public var tables: [String] = []
    public var tableUses: [FlowTableUse] = []
    /// True when a repository was too large to read completely.
    public var truncated = false

    public init() {}
}

public struct FlowProject: Codable, Equatable {
    public var name: String
    public var path: String
    /// As in `InfraUnit.kind`.
    public var kind: String
    public var runtime: String
}

/// A screen, feature or module: the files that belong together in one project.
public struct FlowArea: Codable, Equatable, Hashable {
    public var project: Int
    public var name: String
}

public struct FlowFile: Codable, Equatable {
    public var path: String
    public var area: Int
}

public struct FlowImport: Codable, Equatable, Hashable {
    /// The importing file.
    public var from: Int
    public var to: Int
}

public struct FlowEndpoint: Codable, Equatable {
    public var file: Int
    public var line: Int
    /// "GET" … | "ANY" | "IPC"
    public var method: String
    public var path: String
    public var handler: String
}

/// A place in the code that calls an endpoint of the workspace.
public struct FlowCall: Codable, Equatable, Hashable {
    public var file: Int
    public var line: Int
    public var endpoint: Int
}

public struct FlowTableUse: Codable, Equatable, Hashable {
    public var file: Int
    public var line: Int
    public var table: Int
    public var writes: Bool
}
