/// Deterministic width estimation for Inter (labels) and JetBrains Mono (subtitles)
/// eliminating any need for browser DOM `getBBox()` layout reflows.
pub fn estimate_inter_width(text: &str, font_size: f64) -> f64 {
    let units: f64 = text
        .chars()
        .map(|c| match c {
            'i' | 'l' | 'I' | '|' | '.' | ',' | ':' | ';' | '!' | '\'' => 0.28,
            'f' | 'j' | 'r' | 't' | '(' | ')' | '[' | ']' | '-' => 0.36,
            'm' | 'w' | 'M' | 'W' => 0.86,
            'A'..='Z' => 0.68,
            '0'..='9' => 0.56,
            ' ' => 0.28,
            _ => 0.54,
        })
        .sum();
    units * font_size
}

pub fn estimate_mono_width(text: &str, font_size: f64) -> f64 {
    (text.chars().count() as f64) * font_size * 0.60
}

pub fn compute_node_size(label: &str, subtitle: Option<&str>, er_col_count: usize) -> (f64, f64) {
    let lw = estimate_inter_width(label, 13.5);
    let sw = subtitle.map(|s| estimate_mono_width(s, 11.0)).unwrap_or(0.0);
    let base_w = lw.max(sw) + 44.0;
    let width = base_w.clamp(156.0, 320.0);
    let height = if er_col_count > 0 {
        46.0 + (er_col_count as f64) * 20.0
    } else if subtitle.is_some() {
        64.0
    } else {
        48.0
    };
    (width, height)
}
