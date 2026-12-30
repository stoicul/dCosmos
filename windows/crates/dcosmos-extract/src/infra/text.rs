//! Small line-based readers. They keep line numbers, which the evidence needs.

/// One `key: value` pair or list item, with the keys that lead to it. List items are `-0`, `-1`, …
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct YamlEntry {
    pub path: Vec<String>,
    pub value: String,
    pub line: u32,
}

impl YamlEntry {
    pub fn key(&self) -> &str {
        self.path.last().map(String::as_str).unwrap_or("")
    }

    pub fn starts_with(&self, prefix: &[&str]) -> bool {
        self.path.len() >= prefix.len() && self.path.iter().zip(prefix).all(|(a, b)| a == b)
    }
}

/// Reads block-style YAML. Anchors and multi-document files are read as plain entries.
pub fn yaml_entries(text: &str) -> Vec<YamlEntry> {
    let mut stack: Vec<(usize, String)> = Vec::new();
    let mut out = Vec::new();
    let mut items = 0usize;
    for (idx, raw) in text.lines().enumerate() {
        let line = idx as u32 + 1;
        let body = match raw.find(" #") {
            Some(at) if raw[..at].matches(['"', '\'']).count() % 2 == 0 => &raw[..at],
            _ => raw,
        };
        let mut rest = body.trim_start();
        let mut indent = body.len() - rest.len();
        rest = rest.trim_end();
        if rest.is_empty() || rest.starts_with('#') || rest == "---" {
            continue;
        }
        while rest == "-" || rest.starts_with("- ") {
            while stack
                .last()
                .is_some_and(|(i, k)| *i > indent || (*i == indent && k.starts_with('-')))
            {
                stack.pop();
            }
            stack.push((indent, format!("-{items}")));
            items += 1;
            let after = rest[1..].trim_start();
            indent += rest.len() - after.len();
            rest = after;
        }
        if rest.is_empty() {
            continue;
        }
        let split = if rest.starts_with(['"', '\'', '{', '[']) && !rest.ends_with(':') && !rest.contains("\": ") {
            None
        } else if let Some(at) = rest.find(": ") {
            Some((&rest[..at], rest[at + 2..].trim()))
        } else {
            rest.strip_suffix(':').map(|k| (k, ""))
        };
        match split {
            Some((key, value)) => {
                while stack.last().is_some_and(|(i, _)| *i >= indent) {
                    stack.pop();
                }
                stack.push((indent, unquote(key).to_string()));
                out.push(YamlEntry {
                    path: stack.iter().map(|(_, k)| k.clone()).collect(),
                    value: unquote(value).to_string(),
                    line,
                });
            }
            None => out.push(YamlEntry {
                path: stack.iter().map(|(_, k)| k.clone()).collect(),
                value: unquote(rest).to_string(),
                line,
            }),
        }
    }
    out
}

pub fn unquote(s: &str) -> &str {
    let s = s.trim();
    for q in ['"', '\''] {
        if let Some(inner) = s.strip_prefix(q).and_then(|r| r.strip_suffix(q)) {
            return inner;
        }
    }
    s
}

/// Items of a flow list such as `[db, "cache"]`.
pub fn flow_list(value: &str) -> Vec<String> {
    value
        .strip_prefix('[')
        .and_then(|v| v.strip_suffix(']'))
        .map(|v| v.split(',').map(|x| unquote(x).to_string()).filter(|x| !x.is_empty()).collect())
        .unwrap_or_default()
}

/// First quoted string at or after `from`, on the same line.
pub fn quoted_after(line: &str, from: usize) -> Option<String> {
    let rest = line.get(from..)?;
    let (start, quote) = rest.char_indices().find(|(_, c)| matches!(c, '"' | '\'' | '`'))?;
    let inner = &rest[start + 1..];
    let end = inner.find(quote)?;
    let s = &inner[..end];
    (!s.is_empty()).then(|| s.to_string())
}

/// Removes `//` and `/* */` comments outside strings, for `wrangler.jsonc`. Also drops trailing commas.
pub fn strip_json_comments(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    let mut in_str = false;
    while let Some(c) = chars.next() {
        if in_str {
            out.push(c);
            if c == '\\' {
                out.extend(chars.next());
            } else if c == '"' {
                in_str = false;
            }
            continue;
        }
        match (c, chars.peek()) {
            ('/', Some('/')) => {
                for n in chars.by_ref() {
                    if n == '\n' {
                        out.push('\n');
                        break;
                    }
                }
            }
            ('/', Some('*')) => {
                chars.next();
                let mut prev = ' ';
                for n in chars.by_ref() {
                    if prev == '*' && n == '/' {
                        break;
                    }
                    prev = n;
                }
            }
            (']' | '}', _) => {
                let keep = out.trim_end().len();
                if out[..keep].ends_with(',') {
                    out.truncate(keep - 1);
                }
                out.push(c);
            }
            _ => {
                in_str = c == '"';
                out.push(c);
            }
        }
    }
    out
}

/// 1-based line of the first occurrence of `needle`.
pub fn line_of(text: &str, needle: &str) -> u32 {
    text.lines().position(|l| l.contains(needle)).map_or(1, |i| i as u32 + 1)
}

/// Words of an identifier: `OrdersQueue`, `orders-queue` and `ORDERS_QUEUE_URL` share `orders`.
pub fn words(raw: &str) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    let mut cur = String::new();
    let mut prev_lower = false;
    for c in raw.chars() {
        if !c.is_ascii_alphanumeric() {
            if !cur.is_empty() {
                out.push(std::mem::take(&mut cur));
            }
            prev_lower = false;
            continue;
        }
        if c.is_ascii_uppercase() && prev_lower && !cur.is_empty() {
            out.push(std::mem::take(&mut cur));
        }
        prev_lower = c.is_ascii_lowercase() || c.is_ascii_digit();
        cur.push(c.to_ascii_lowercase());
    }
    if !cur.is_empty() {
        out.push(cur);
    }
    out
}

/// Key under which a declared resource and its use in code meet.
pub fn match_name(raw: &str) -> String {
    const FILLER: &[&str] = &["queue", "topic", "bucket", "url", "arn", "name", "stream", "id", "aws", "sqs", "sns", "s3"];
    let all = words(raw);
    let kept: Vec<&str> = all.iter().map(String::as_str).filter(|w| !FILLER.contains(w)).collect();
    if kept.is_empty() { all.concat() } else { kept.concat() }
}

/// Drops `${…}` parts: `${var.env}-jobs` becomes `jobs`.
pub fn strip_interpolation(raw: &str) -> String {
    let mut out = String::new();
    let mut rest = raw;
    while let Some(at) = rest.find("${") {
        out.push_str(&rest[..at]);
        let mut depth = 0;
        let end = rest[at..].char_indices().find_map(|(i, c)| {
            depth += match c {
                '{' => 1,
                '}' => -1,
                _ => 0,
            };
            (c == '}' && depth == 0).then_some(at + i + 1)
        });
        rest = end.map_or("", |e| &rest[e..]);
    }
    out.push_str(rest);
    out.trim_matches(['-', '_', '.', ':', '/', ' ']).to_string()
}
