use std::collections::HashMap;

pub const SOURCE_OTHER: u8 = 0;
pub const SOURCE_ALGORA_JOBS: u8 = 1;
pub const SOURCE_ALGORA_CHALLENGE: u8 = 2;

#[inline]
fn to_ascii_lower_byte(b: u8) -> u8 {
    if b.is_ascii_uppercase() { b + 32 } else { b }
}

/// ASCII case-insensitive substring check at byte offset `pos`.
#[inline]
fn starts_with_ignore_ascii_case(hay: &[u8], pos: usize, needle_lower: &[u8]) -> bool {
    if pos + needle_lower.len() > hay.len() {
        return false;
    }
    for (i, &nb) in needle_lower.iter().enumerate() {
        if to_ascii_lower_byte(hay[pos + i]) != nb {
            return false;
        }
    }
    true
}

/// Deterministic linear-time spam detector matching JS SPAM_PATTERNS:
///   /bounty[-_]?plaza/i
///   /bug[-_]?bounty(?!-platforms)/i
///   /oss-hunter/i
///   /misakanet/i
pub fn is_spam_haystack(haystack: &str) -> bool {
    let b = haystack.as_bytes();
    let n = b.len();
    let mut i = 0;
    while i < n {
        let c = to_ascii_lower_byte(b[i]);
        match c {
            b'b' => {
                // Check bounty[-_]?plaza
                if starts_with_ignore_ascii_case(b, i, b"bounty") {
                    let mut j = i + 6;
                    if j < n && (b[j] == b'-' || b[j] == b'_') {
                        j += 1;
                    }
                    if starts_with_ignore_ascii_case(b, j, b"plaza") {
                        return true;
                    }
                }
                // Check bug[-_]?bounty(?!-platforms)
                if starts_with_ignore_ascii_case(b, i, b"bug") {
                    let mut j = i + 3;
                    if j < n && (b[j] == b'-' || b[j] == b'_') {
                        j += 1;
                    }
                    if starts_with_ignore_ascii_case(b, j, b"bounty") {
                        let after = j + 6;
                        if !starts_with_ignore_ascii_case(b, after, b"-platforms") {
                            return true;
                        }
                    }
                }
            }
            b'o' if starts_with_ignore_ascii_case(b, i, b"oss-hunter") => {
                return true;
            }
            b'm' if starts_with_ignore_ascii_case(b, i, b"misakanet") => {
                return true;
            }
            _ => {}
        }
        i += 1;
    }
    false
}

pub fn is_spam(owner: &str, repo: &str, title: &str) -> bool {
    let mut hay = String::with_capacity(owner.len() + repo.len() + title.len() + 2);
    hay.push_str(owner);
    hay.push('/');
    hay.push_str(repo);
    hay.push(' ');
    hay.push_str(title);
    is_spam_haystack(&hay)
}

/// Exact match to `/^\s*\[\s*bounty\s*[:\]]/i`.
pub fn is_bait_title(title: &str) -> bool {
    let trimmed = title.trim_start();
    let Some(rest) = trimmed.strip_prefix('[') else {
        return false;
    };
    let rest = rest.trim_start();
    let bytes = rest.as_bytes();
    if bytes.len() < 7 || !starts_with_ignore_ascii_case(bytes, 0, b"bounty") {
        return false;
    }
    let after = rest[6..].trim_start();
    after.starts_with(':') || after.starts_with(']')
}

/// Exact match to `/\$(\d[\d,]*)/`.
pub fn title_amount_usd(title: &str) -> Option<f64> {
    let b = title.as_bytes();
    let n = b.len();
    let mut i = 0;
    while i + 1 < n {
        if b[i] == b'$' && b[i + 1].is_ascii_digit() {
            let mut val: f64 = 0.0;
            let mut j = i + 1;
            while j < n {
                let ch = b[j];
                if ch.is_ascii_digit() {
                    val = val * 10.0 + f64::from(ch - b'0');
                } else if ch != b',' {
                    break;
                }
                j += 1;
            }
            return Some(val);
        }
        i += 1;
    }
    None
}

/// Single-pass O(N) HTML tag + <script>/<style> stripper + entity decoder.
/// Exact parity with radar.mjs htmlToPlainText without quadratic lowercasing.
pub fn html_to_plain_text(html: &str, collapse_blank_lines: bool, decode_entities: bool) -> String {
    let bytes = html.as_bytes();
    let n = bytes.len();
    let mut raw = String::with_capacity(n);
    let mut i = 0;

    while i < n {
        if bytes[i] == b'<' {
            // Find closing '>'
            let mut close_tag = None;
            let mut k = i + 1;
            while k < n {
                if bytes[k] == b'>' {
                    close_tag = Some(k);
                    break;
                }
                k += 1;
            }
            let Some(gt) = close_tag else {
                raw.push_str(&html[i..]);
                break;
            };
            // Check <script ...>
            if starts_with_ignore_ascii_case(bytes, i + 1, b"script")
                && (i + 7 < n)
                && (bytes[i + 7] == b'>' || bytes[i + 7].is_ascii_whitespace())
            {
                let mut end = None;
                let mut p = gt + 1;
                while p + 8 <= n {
                    if bytes[p] == b'<' && starts_with_ignore_ascii_case(bytes, p, b"</script") {
                        end = Some(p);
                        break;
                    }
                    p += 1;
                }
                if let Some(ep) = end {
                    let mut end_gt = None;
                    let mut q = ep + 8;
                    while q < n {
                        if bytes[q] == b'>' {
                            end_gt = Some(q);
                            break;
                        }
                        q += 1;
                    }
                    i = end_gt.map_or(n, |idx| idx + 1);
                } else {
                    i = n;
                }
                raw.push('\n');
                continue;
            }
            // Check <style ...>
            if starts_with_ignore_ascii_case(bytes, i + 1, b"style")
                && (i + 6 < n)
                && (bytes[i + 6] == b'>' || bytes[i + 6].is_ascii_whitespace())
            {
                let mut end = None;
                let mut p = gt + 1;
                while p + 7 <= n {
                    if bytes[p] == b'<' && starts_with_ignore_ascii_case(bytes, p, b"</style") {
                        end = Some(p);
                        break;
                    }
                    p += 1;
                }
                if let Some(ep) = end {
                    let mut end_gt = None;
                    let mut q = ep + 7;
                    while q < n {
                        if bytes[q] == b'>' {
                            end_gt = Some(q);
                            break;
                        }
                        q += 1;
                    }
                    i = end_gt.map_or(n, |idx| idx + 1);
                } else {
                    i = n;
                }
                raw.push('\n');
                continue;
            }
            i = gt + 1;
            raw.push('\n');
            continue;
        }
        // Copy chunk up to next '<' in one slice copy
        let start = i;
        i += 1;
        while i < n && bytes[i] != b'<' {
            i += 1;
        }
        raw.push_str(&html[start..i]);
    }

    let decoded = if decode_entities && raw.contains('&') {
        decode_known_entities(&raw)
    } else {
        raw
    };

    if collapse_blank_lines && decoded.contains("\n\n") {
        let mut out = String::with_capacity(decoded.len());
        let mut prev_nl = false;
        for ch in decoded.chars() {
            if ch == '\n' {
                if !prev_nl {
                    out.push('\n');
                    prev_nl = true;
                }
            } else {
                prev_nl = false;
                out.push(ch);
            }
        }
        out
    } else {
        decoded
    }
}

fn decode_known_entities(src: &str) -> String {
    let b = src.as_bytes();
    let n = b.len();
    let mut out = String::with_capacity(n);
    let mut i = 0;
    let mut last = 0;
    while i < n {
        if b[i] == b'&' {
            let rest = &src[i..];
            let matched = if rest.starts_with("&amp;") {
                Some(("&", 5))
            } else if rest.starts_with("&quot;") {
                Some(("\"", 6))
            } else if rest.starts_with("&#39;") {
                Some(("'", 5))
            } else if rest.starts_with("&apos;") {
                Some(("'", 6))
            } else if rest.starts_with("&lbrace;") {
                Some(("{", 8))
            } else if rest.starts_with("&rbrace;") {
                Some(("}", 8))
            } else {
                None
            };
            if let Some((rep, len)) = matched {
                out.push_str(&src[last..i]);
                out.push_str(rep);
                i += len;
                last = i;
                continue;
            }
        }
        i += 1;
    }
    out.push_str(&src[last..]);
    out
}

/// Fast single-pass HTML escaping (&, <, >, ", ').
pub fn escape_html(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut first = None;
    for (idx, &b) in bytes.iter().enumerate() {
        if matches!(b, b'&' | b'<' | b'>' | b'"' | b'\'') {
            first = Some(idx);
            break;
        }
    }
    let Some(start) = first else {
        return input.to_owned();
    };
    let mut out = String::with_capacity(input.len() + 16);
    out.push_str(&input[..start]);
    let mut last = start;
    for (idx, &b) in bytes[start..].iter().enumerate() {
        let rep = match b {
            b'&' => "&amp;",
            b'<' => "&lt;",
            b'>' => "&gt;",
            b'"' => "&quot;",
            b'\'' => "&#39;",
            _ => continue,
        };
        let pos = start + idx;
        out.push_str(&input[last..pos]);
        out.push_str(rep);
        last = pos + 1;
    }
    out.push_str(&input[last..]);
    out
}

/// Fast single-pass UTF-16 HTML escaping (&, <, >, ", ') preserving lone surrogates
/// for 100% bit-for-bit JS String parity.
pub fn escape_html_utf16(units: &[u16]) -> Vec<u16> {
    const AMP: [u16; 5] = [b'&' as u16, b'a' as u16, b'm' as u16, b'p' as u16, b';' as u16];
    const LT: [u16; 4] = [b'&' as u16, b'l' as u16, b't' as u16, b';' as u16];
    const GT: [u16; 4] = [b'&' as u16, b'g' as u16, b't' as u16, b';' as u16];
    const QUOT: [u16; 6] = [b'&' as u16, b'q' as u16, b'u' as u16, b'o' as u16, b't' as u16, b';' as u16];
    const APOS: [u16; 5] = [b'&' as u16, b'#' as u16, b'3' as u16, b'9' as u16, b';' as u16];

    let mut out = Vec::with_capacity(units.len() + 16);
    let mut last = 0;
    for (i, &u) in units.iter().enumerate() {
        let rep: &[u16] = match u {
            0x26 => &AMP,  // &
            0x3C => &LT,   // <
            0x3E => &GT,   // >
            0x22 => &QUOT, // "
            0x27 => &APOS, // '
            _ => continue,
        };
        if i > last {
            out.extend_from_slice(&units[last..i]);
        }
        out.extend_from_slice(rep);
        last = i + 1;
    }
    if last < units.len() {
        out.extend_from_slice(&units[last..]);
    }
    out
}

/// XML 1.0 escaping operating directly on UTF-16 code units from JS so that
/// lone surrogates (\uD800..\uDFFF) are stripped with 100% parity to JS regex
/// `/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu`.
pub fn escape_xml_utf16(units: &[u16]) -> String {
    let mut out = String::with_capacity(units.len() + 16);
    let mut i = 0;
    let n = units.len();
    while i < n {
        let u = units[i];
        if u < 0x80 {
            match u as u8 {
                b'&' => out.push_str("&amp;"),
                b'<' => out.push_str("&lt;"),
                b'>' => out.push_str("&gt;"),
                b'"' => out.push_str("&quot;"),
                b'\'' => out.push_str("&apos;"),
                0x09 | 0x0A | 0x0D | 0x20..=0x7F => out.push(u as u8 as char),
                _ => {} // C0 illegal XML 1.0 control char -> drop
            }
            i += 1;
        } else if (0xD800..=0xDBFF).contains(&u) {
            if i + 1 < n {
                let lo = units[i + 1];
                if (0xDC00..=0xDFFF).contains(&lo) {
                    let cp = 0x10000 + (((u32::from(u) - 0xD800) << 10) | (u32::from(lo) - 0xDC00));
                    if let Some(ch) = char::from_u32(cp) {
                        out.push(ch);
                    }
                    i += 2;
                    continue;
                }
            }
            // Lone high surrogate -> drop
            i += 1;
        } else if (0xDC00..=0xDFFF).contains(&u) || u == 0xFFFE || u == 0xFFFF {
            // Lone low surrogate or U+FFFE/U+FFFF -> drop
            i += 1;
        } else {
            if let Some(ch) = char::from_u32(u32::from(u)) {
                out.push(ch);
            }
            i += 1;
        }
    }
    out
}

/// Deterministic opportunity score (0..=12), exact parity with radar.mjs `scoreBounty`.
/// `NaN` represents null/undefined for optional numeric fields.
#[inline]
pub fn score_bounty(
    source_code: u8,
    amount_usd: f64,
    age_days: f64,
    claim_count: f64,
    open_competing_prs: f64,
    repo_pushed_days_ago: f64,
) -> i32 {
    if source_code == SOURCE_ALGORA_JOBS {
        return 7;
    }
    if source_code == SOURCE_ALGORA_CHALLENGE {
        let amt = if amount_usd.is_nan() { 0.0 } else { amount_usd };
        return if amt >= 5000.0 { 9 } else { 8 };
    }
    let mut score: i32 = 0;
    let amt = if amount_usd.is_nan() { 0.0 } else { amount_usd };
    if amt >= 1000.0 {
        score += 4;
    } else if amt >= 250.0 {
        score += 3;
    } else if amt >= 100.0 {
        score += 2;
    } else if amt >= 30.0 {
        score += 1;
    }

    if !age_days.is_nan() {
        if age_days <= 3.0 {
            score += 3;
        } else if age_days <= 14.0 {
            score += 2;
        } else if age_days <= 60.0 {
            score += 1;
        }
    }

    if !claim_count.is_nan() {
        if claim_count == 0.0 {
            score += 2;
        } else if claim_count <= 2.0 {
            score += 1;
        }
    }

    if !open_competing_prs.is_nan() && open_competing_prs == 0.0 {
        score += 2;
    }

    if !repo_pushed_days_ago.is_nan() && repo_pushed_days_ago <= 7.0 {
        score += 1;
    }

    score
}

pub struct BatchDedupeRankOutput {
    pub indices: Vec<i32>,
    pub scores: Vec<i32>,
    pub amounts: Vec<f64>,
}

/// Bulk O(N) deduplication (keeping first-seen record & max truthy amountUsd),
/// deterministic scoring, and optional stable ranking by (score desc, amount desc).
#[allow(clippy::too_many_arguments)]
pub fn dedupe_score_rank_batch(
    keys: &[String],
    source_codes: &[u8],
    amounts: &[f64],
    age_days: &[f64],
    claim_counts: &[f64],
    open_prs: &[f64],
    repo_pushed_days: &[f64],
    do_dedupe: bool,
    do_rank: bool,
) -> BatchDedupeRankOutput {
    let n = keys.len();
    let mut kept: Vec<(usize, f64)> = Vec::with_capacity(n);

    if do_dedupe {
        let mut seen: HashMap<&str, usize> = HashMap::with_capacity(n);
        for i in 0..n {
            let k = keys[i].as_str();
            let amt = amounts[i];
            if let Some(&pos) = seen.get(k) {
                let cur = kept[pos].1;
                let amt_truthy = !amt.is_nan() && amt != 0.0;
                let cur_truthy = !cur.is_nan() && cur != 0.0;
                if amt_truthy && (!cur_truthy || amt > cur) {
                    kept[pos].1 = amt;
                }
            } else {
                let pos = kept.len();
                seen.insert(k, pos);
                kept.push((i, amt));
            }
        }
    } else {
        for (i, &amt) in amounts.iter().enumerate().take(n) {
            kept.push((i, amt));
        }
    }

    let mut entries: Vec<(usize, i32, f64)> = kept
        .into_iter()
        .map(|(idx, amt)| {
            let sc = score_bounty(
                source_codes[idx],
                amt,
                age_days[idx],
                claim_counts[idx],
                open_prs[idx],
                repo_pushed_days[idx],
            );
            (idx, sc, amt)
        })
        .collect();

    if do_rank {
        entries.sort_by(|a, b| {
            b.1.cmp(&a.1).then_with(|| {
                let am = if a.2.is_nan() { 0.0 } else { a.2 };
                let bm = if b.2.is_nan() { 0.0 } else { b.2 };
                bm.total_cmp(&am)
            })
        });
    }

    let len = entries.len();
    let mut indices = Vec::with_capacity(len);
    let mut scores = Vec::with_capacity(len);
    let mut out_amounts = Vec::with_capacity(len);
    for (idx, sc, amt) in entries {
        indices.push(idx as i32);
        scores.push(sc);
        out_amounts.push(amt);
    }

    BatchDedupeRankOutput {
        indices,
        scores,
        amounts: out_amounts,
    }
}

/// Bulk spam & bait check returning a byte flag per item (1 = spam/bait, 0 = clean).
pub fn filter_spam_batch(haystacks: &[String], titles: &[String], check_bait: bool) -> Vec<u8> {
    let n = haystacks.len();
    let mut flags = Vec::with_capacity(n);
    for i in 0..n {
        let spam = is_spam_haystack(&haystacks[i]);
        let bait = check_bait && i < titles.len() && is_bait_title(&titles[i]);
        flags.push(u8::from(spam || bait));
    }
    flags
}


/// Zero-allocation spam & bait check on a `\x01`-delimited buffer of `org/repo\x00title` records.
pub fn filter_spam_packed(packed: &str, check_bait: bool) -> Vec<u8> {
    if packed.is_empty() {
        return Vec::new();
    }
    let bytes = packed.as_bytes();
    let mut flags = Vec::with_capacity(bytes.len() / 32 + 16);
    for rec in packed.split('\x01') {
        let mut spam = false;
        let mut bait = false;
        if let Some(nul) = rec.find('\0') {
            let repo_part = &rec[..nul];
            let title_part = &rec[nul + 1..];
            // Exact match to `${org}/${repo} ${title}`: a spam token never spans across the space
            // because none of SPAM_PATTERNS contain whitespace.
            if is_spam_haystack(repo_part) || is_spam_haystack(title_part) {
                spam = true;
            } else if check_bait && is_bait_title(title_part) {
                bait = true;
            }
        } else if is_spam_haystack(rec) {
            spam = true;
        }
        flags.push(u8::from(spam || bait));
    }
    flags
}

/// Zero-allocation dedupe+score+rank using `\x00`-delimited keys in a single string.
#[allow(clippy::too_many_arguments)]
pub fn dedupe_score_rank_packed(
    packed_keys: &str,
    source_codes: &[u8],
    amounts: &[f64],
    age_days: &[f64],
    claim_counts: &[f64],
    open_prs: &[f64],
    repo_pushed_days: &[f64],
    do_dedupe: bool,
    do_rank: bool,
) -> BatchDedupeRankOutput {
    let n = source_codes.len();
    let mut kept: Vec<(usize, f64)> = Vec::with_capacity(n);

    if do_dedupe {
        let mut seen: HashMap<&[u8], usize> = HashMap::with_capacity(n);
        for (i, k_str) in packed_keys.split('\0').take(n).enumerate() {
            let k = k_str.as_bytes();
            let amt = amounts[i];
            if let Some(&pos) = seen.get(k) {
                let cur = kept[pos].1;
                let amt_truthy = !amt.is_nan() && amt != 0.0;
                let cur_truthy = !cur.is_nan() && cur != 0.0;
                if amt_truthy && (!cur_truthy || amt > cur) {
                    kept[pos].1 = amt;
                }
            } else {
                let pos = kept.len();
                seen.insert(k, pos);
                kept.push((i, amt));
            }
        }
    } else {
        for (i, &amt) in amounts.iter().enumerate().take(n) {
            kept.push((i, amt));
        }
    }

    let mut entries: Vec<(usize, i32, f64)> = kept
        .into_iter()
        .map(|(idx, amt)| {
            let sc = score_bounty(
                source_codes[idx],
                amt,
                age_days[idx],
                claim_counts[idx],
                open_prs[idx],
                repo_pushed_days[idx],
            );
            (idx, sc, amt)
        })
        .collect();

    if do_rank {
        entries.sort_by(|a, b| {
            b.1.cmp(&a.1).then_with(|| {
                let am = if a.2.is_nan() { 0.0 } else { a.2 };
                let bm = if b.2.is_nan() { 0.0 } else { b.2 };
                bm.total_cmp(&am)
            })
        });
    }

    let len = entries.len();
    let mut indices = Vec::with_capacity(len);
    let mut scores = Vec::with_capacity(len);
    let mut out_amounts = Vec::with_capacity(len);
    for (idx, sc, amt) in entries {
        indices.push(idx as i32);
        scores.push(sc);
        out_amounts.push(amt);
    }

    BatchDedupeRankOutput {
        indices,
        scores,
        amounts: out_amounts,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_spam_and_bait_parity() {
        assert!(is_spam("bounty-plaza", "x", "anything"));
        assert!(is_spam("Bounty_Plaza", "x", "anything"));
        assert!(is_spam("someone", "oss-hunter", "anything"));
        assert!(is_spam("x", "y", "join our bug_bounty program"));
        assert!(is_spam("x", "misakanet", "task"));
        assert!(!is_spam("x", "bug-bounty-platforms", "list"));
        assert!(!is_spam("acme", "widgets", "Add CSV export"));

        assert!(is_bait_title("[Bounty: $500] Fix it"));
        assert!(is_bait_title("  [ bounty ] do thing"));
        assert!(!is_bait_title("Fix parser ($100)"));
        assert!(!is_bait_title("Bounty program docs"));
    }

    #[test]
    fn test_title_amount_usd() {
        assert_eq!(title_amount_usd("[BOUNTY] WearOS Support [$1,340]"), Some(1340.0));
        assert_eq!(title_amount_usd("fix X ($100) or $200"), Some(100.0));
        assert_eq!(title_amount_usd("no money here"), None);
    }

    #[test]
    fn test_html_to_plain_text() {
        let html = r#"<SCRIPT>alert(1)</script foo="bar"><style>body{}</style ><p>Pay &amp;quot;$500&quot; &lbrace;ok&rbrace;</p>"#;
        let plain = html_to_plain_text(html, true, true);
        assert!(!plain.contains("alert"));
        assert!(!plain.contains("body"));
        assert_eq!(plain.trim(), r#"Pay &quot;$500" {ok}"#);
    }

    #[test]
    fn test_escape_html_and_xml_utf16() {
        assert_eq!(
            escape_html(r#"<script>"a" & 'b'</script>"#),
            "&lt;script&gt;&quot;a&quot; &amp; &#39;b&#39;&lt;/script&gt;"
        );
        // Include C0 control (0x0001), lone surrogate (0xD800), and valid emoji 🎯 (0xD83C, 0xDFAF)
        let mut units: Vec<u16> = "a<b&'c'".encode_utf16().collect();
        units.push(0x0001);
        units.push(0xD800);
        units.extend("🎯".encode_utf16());
        units.push(0xFFFF);
        assert_eq!(escape_xml_utf16(&units), "a&lt;b&amp;&apos;c&apos;🎯");
        let html_u16 = escape_html_utf16(&units);
        assert!(html_u16.contains(&0xD800));
    }

    #[test]
    fn test_score_and_dedupe_rank() {
        assert_eq!(score_bounty(SOURCE_ALGORA_JOBS, f64::NAN, f64::NAN, f64::NAN, f64::NAN, f64::NAN), 7);
        assert_eq!(score_bounty(SOURCE_ALGORA_CHALLENGE, 15000.0, f64::NAN, f64::NAN, f64::NAN, f64::NAN), 9);
        assert_eq!(score_bounty(SOURCE_OTHER, 1000.0, 1.0, 0.0, 0.0, 2.0), 12);

        let keys = vec!["a/b#1".to_string(), "a/b#1".to_string(), "c/d#2".to_string()];
        let out = dedupe_score_rank_batch(
            &keys,
            &[0, 0, 2],
            &[100.0, 500.0, 15000.0],
            &[10.0, 10.0, f64::NAN],
            &[0.0, 0.0, f64::NAN],
            &[0.0, 0.0, f64::NAN],
            &[1.0, 1.0, f64::NAN],
            true,
            true,
        );
        // a/b#1 merged to 500 -> score 3+2+2+2+1 = 10; c/d#2 challenge 15000 -> score 9
        assert_eq!(out.indices, vec![0, 2]);
        assert_eq!(out.scores, vec![10, 9]);
        assert_eq!(out.amounts, vec![500.0, 15000.0]);
        let packed = dedupe_score_rank_packed(
            "a/b#1\0a/b#1\0c/d#2", &[0, 0, 2], &[100.0, 500.0, 15000.0],
            &[10.0, 10.0, f64::NAN], &[0.0, 0.0, f64::NAN], &[0.0, 0.0, f64::NAN], &[1.0, 1.0, f64::NAN], true, true,
        );
        assert_eq!(packed.indices, out.indices);
        assert_eq!(packed.scores, out.scores);
        assert_eq!(packed.amounts, out.amounts);
        assert_eq!(filter_spam_packed("bounty-plaza/x\0ok\x01acme/core\0[Bounty: $10] hi\x01acme/core\0Real fix", true), vec![1, 1, 0]);
    }
}
