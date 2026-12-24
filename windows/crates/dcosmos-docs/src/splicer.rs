use dcosmos_mermaid::{parse_sync_directive, SyncDirective};

#[derive(Debug, Clone)]
pub struct FencedMermaidBlock {
    pub sync: Option<SyncDirective>,
    /// Exact byte offset of the first character inside the fence (right after the opening newline).
    pub inner_start_byte: usize,
    /// Exact byte offset just before the closing ``` line.
    pub inner_end_byte: usize,
    pub start_line: u32,
    pub end_line: u32,
    pub inner_content: String,
    pub uses_crlf: bool,
}

/// Scans a Markdown / Astro Starlight `.mdx` file and returns byte-accurate spans
/// for every fenced ` ```mermaid ` block without touching frontmatter or JSX.
pub fn find_mermaid_blocks(content: &str) -> Vec<FencedMermaidBlock> {
    let mut blocks = Vec::new();
    let mut byte_pos = 0usize;
    let mut line_no = 0u32;

    let mut in_fence = false;
    let mut fence_start_line = 0u32;
    let mut inner_start = 0usize;
    let mut inner_crlf = false;

    for chunk in content.split_inclusive('\n') {
        line_no += 1;
        let line_len = chunk.len();
        let line_has_crlf = chunk.ends_with("\r\n");
        let line_str = chunk.trim_end_matches(['\r', '\n']);
        let trimmed = line_str.trim_start();

        if !in_fence {
            if let Some(after) = trimmed.strip_prefix("```") {
                if after.trim().to_ascii_lowercase().starts_with("mermaid") {
                    in_fence = true;
                    fence_start_line = line_no;
                    inner_start = byte_pos + line_len;
                    inner_crlf = line_has_crlf;
                }
            }
        } else if trimmed.starts_with("```") {
            let inner_end = byte_pos;
            let inner_slice = &content[inner_start..inner_end];
            let sync = inner_slice.lines().find_map(parse_sync_directive);
            blocks.push(FencedMermaidBlock {
                sync,
                inner_start_byte: inner_start,
                inner_end_byte: inner_end,
                start_line: fence_start_line,
                end_line: line_no,
                inner_content: inner_slice.to_string(),
                uses_crlf: inner_crlf,
            });
            in_fence = false;
        }

        byte_pos += line_len;
    }

    blocks
}

/// Surgically replaces ONLY the inner byte range `[start_byte..end_byte]` of a fenced
/// Mermaid block, preserving frontmatter, JSX tags, prose, and original LF/CRLF line endings
/// 100% byte-for-byte outside that block.
pub fn splice_mermaid_block(
    original: &str,
    start_byte: usize,
    end_byte: usize,
    new_mermaid_lf: &str,
    uses_crlf: bool,
) -> String {
    let eol = if uses_crlf { "\r\n" } else { "\n" };
    let normalized = new_mermaid_lf
        .replace("\r\n", "\n")
        .trim_end_matches('\n')
        .to_string();
    let replacement = if uses_crlf {
        format!("{}{eol}", normalized.replace('\n', "\r\n"))
    } else {
        format!("{normalized}{eol}")
    };

    let mut out = String::with_capacity(original.len() + replacement.len());
    out.push_str(&original[..start_byte]);
    out.push_str(&replacement);
    out.push_str(&original[end_byte..]);
    out
}
