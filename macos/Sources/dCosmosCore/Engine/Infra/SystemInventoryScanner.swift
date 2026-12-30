import Foundation

/// Reads the system design out of a workspace without AI: which services exist, which databases,
/// queues, buckets and external APIs they use, and how data moves between them.
///
/// Sources are Compose files, wrangler, Terraform, CloudFormation / SAM / Serverless, CDK / Pulumi / SST,
/// Bicep, package manifests and the imports and API hosts in code. Values of environment variables are
/// never copied into the result.
public enum SystemInventoryScanner {
    /// Reads the whole system behind a set of projects.
    public static func scan(projectPaths: [String]) -> SystemInventory {
        let (projects, roots) = InfraFiles.workspace(of: projectPaths)
        let listed = roots.map(InfraFiles.relevant)
        let units = InfraScanUnit.find(projects: projects, roots: roots, files: listed.flatMap(\.files))
        let builder = InfraBuilder(units: units)
        let configs = InfraConfigReader(builder)
        // Longest first, so that the first match is the innermost one.
        let unitOrder = units.indices.sorted { units[$0].dir.utf8.count > units[$1].dir.utf8.count }
        let projectOrder = projects.sorted { $0.utf8.count > $1.utf8.count }

        for (rootIndex, root) in roots.enumerated() {
            for path in listed[rootIndex].files {
                let unit = unitOrder.first { InfraPath.contains(units[$0].dir, path) }
                let name = InfraPath.name(path)
                let isConfig = InfraConfigReader.isConfig(name, path: path)
                // Code outside the workspace's projects belongs to something the user did not add.
                if !isConfig && unit == nil && !name.hasSuffix(".sql") && !name.hasSuffix(".prisma") { continue }
                let repo = projectOrder.first { InfraPath.contains($0, path) } ?? root
                let src = InfraSource(
                    text: InfraPath.read(path)[...],
                    rel: InfraPath.relative(path, to: repo),
                    dir: InfraPath.parent(path),
                    root: rootIndex,
                    unit: unit,
                    repoPath: repo
                )
                if isConfig {
                    configs.read(src, name: name)
                } else {
                    InfraCodeReader.read(builder, src, name: name)
                }
            }
        }
        configs.linkResources()
        builder.linkPackages()
        builder.resolveAll()
        return builder.inventory(truncated: listed.contains(where: \.truncated))
    }

    /// Components used by one element, for its internals view.
    public static func scanComponents(in directory: String) -> [InfraComponent] {
        let root = InfraPath.normalized(directory)
        let builder = InfraBuilder(units: [InfraScanUnit(project: root, dir: root, root: 0)])
        let configs = InfraConfigReader(builder)
        for path in InfraFiles.relevant(in: root).files {
            let name = InfraPath.name(path)
            let src = InfraSource(
                text: InfraPath.read(path)[...],
                rel: InfraPath.relative(path, to: root),
                dir: InfraPath.parent(path),
                root: 0,
                unit: 0,
                repoPath: root
            )
            if !InfraConfigReader.isConfig(name, path: path) {
                InfraCodeReader.read(builder, src, name: name)
            } else if !name.hasPrefix("wrangler") {
                // wrangler bindings have their own, name-based path in the internals view.
                configs.read(src, name: name)
            }
        }
        configs.linkResources()
        builder.resolveAll()
        return builder.inventory(truncated: false).components
    }
}
