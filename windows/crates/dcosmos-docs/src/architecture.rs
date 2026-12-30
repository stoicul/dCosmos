//! Reads the answer of an AI that was asked to update `docs/architecture.md`.

/// What the AI answers when the changes do not affect the architecture.
pub const NO_CHANGE: &str = "NO_ARCHITECTURE_CHANGE";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ArchitectureReply {
    NoChange,
    Document(String),
    /// Neither: nothing may be written.
    Unusable,
}

/// Accepts only a complete document: front matter and a closed Mermaid flowchart with connections.
pub fn read_architecture_reply(raw: &str) -> ArchitectureReply {
    let text = raw.replace("\r\n", "\n");
    let lines: Vec<&str> = text.lines().collect();
    let Some(start) = lines.iter().position(|l| l.trim_end() == "---") else {
        let said_no_change = lines.iter().any(|l| l.trim().trim_matches('`') == NO_CHANGE);
        return if said_no_change { ArchitectureReply::NoChange } else { ArchitectureReply::Unusable };
    };
    let mut body = &lines[start..];
    // The whole answer may be wrapped in a ```markdown fence.
    if start > 0 && matches!(lines[start - 1].trim(), "```markdown" | "```md" | "```") {
        let fences = body.iter().filter(|l| l.trim_start().starts_with("```")).count();
        if fences % 2 == 1 {
            let last = body.iter().rposition(|l| l.trim() == "```").unwrap_or(body.len());
            body = &body[..last];
        }
    }
    let closes_front_matter = body.iter().skip(1).any(|l| l.trim_end() == "---");
    let diagram: Option<Vec<&str>> = body.iter().position(|l| l.trim() == "```mermaid").and_then(|open| {
        let rest = &body[open + 1..];
        rest.iter().position(|l| l.trim() == "```").map(|close| rest[..close].to_vec())
    });
    let is_flowchart = diagram.is_some_and(|d| {
        d.iter().any(|l| l.trim().starts_with("flowchart") || l.trim().starts_with("graph "))
            && d.iter().any(|l| l.contains("-->") || l.contains("-.->") || l.contains("==>"))
    });
    if closes_front_matter && is_flowchart {
        ArchitectureReply::Document(format!("{}\n", body.join("\n").trim_end()))
    } else {
        ArchitectureReply::Unusable
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DOC: &str = "---\ntitle: Shop\n---\n\n```mermaid\nflowchart LR\n  a --> b\n```\n\n| A | B |\n| --- | --- |\n";

    #[test]
    fn accepts_only_a_complete_document() {
        let document = ArchitectureReply::Document(DOC.to_string());
        assert_eq!(read_architecture_reply(DOC), document);
        assert_eq!(read_architecture_reply(&format!("Here it is:\n\n{DOC}")), document);
        assert_eq!(read_architecture_reply(&format!("```markdown\n{DOC}```\nDone.")), document);
        assert_eq!(read_architecture_reply("Checked.\nNO_ARCHITECTURE_CHANGE\n"), ArchitectureReply::NoChange);
        for bad in ["", "I updated the file.", "---\ntitle: x\n---\nNo diagram", "---\nt: x\n---\n```mermaid\nflowchart LR\n a --> b"] {
            assert_eq!(read_architecture_reply(bad), ArchitectureReply::Unusable, "{bad}");
        }
    }
}
