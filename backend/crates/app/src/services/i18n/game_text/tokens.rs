use std::borrow::Cow;
use std::collections::HashMap;

#[must_use]
pub fn tokens(text: &str) -> Vec<&str> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < bytes.len() {
        let len = match bytes[i] {
            b'{' => bytes[i + 1..]
                .iter()
                .position(|b| *b == b'}')
                .map(|n| n + 2),
            b'<' => markup(&bytes[i..]),
            _ => None,
        };
        if let Some(len) = len {
            out.push(&text[i..i + len]);
            i += len;
        } else {
            i += 1;
        }
    }
    out
}

const fn word(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'_'
}

fn keyword<'a>(rest: &'a [u8], name: &str) -> Option<&'a [u8]> {
    (rest.len() >= name.len() && rest[..name.len()].eq_ignore_ascii_case(name.as_bytes()))
        .then(|| &rest[name.len()..])
}

fn markup(s: &[u8]) -> Option<usize> {
    let closed = |rest: &[u8]| (rest.first() == Some(&b'>')).then(|| s.len() - rest.len() + 1);
    let rest = &s[1..];
    match rest.first()? {
        b'@' | b'$' => {
            let mut at = 1;
            loop {
                let run = rest[at..].iter().take_while(|b| word(**b)).count();
                if run == 0 {
                    return None;
                }
                at += run;
                if rest.get(at) == Some(&b'.') && rest.get(at + 1).copied().is_some_and(word) {
                    at += 1;
                } else {
                    return closed(&rest[at..]);
                }
            }
        }
        b'/' if rest.get(1) == Some(&b'>') => Some(3),
        _ => {
            if let Some(after) = keyword(rest, "break") {
                return closed(after);
            }
            let rest = rest.strip_prefix(b"/").unwrap_or(rest);
            if let Some(after) = ["i", "b", "u"].iter().find_map(|t| keyword(rest, t))
                && let Some(len) = closed(after)
            {
                return Some(len);
            }
            let after = keyword(rest, "color").or_else(|| keyword(rest, "size"))?;
            match after.first()? {
                b'>' => closed(after),
                b' ' | b'=' => {
                    let end = after.iter().position(|b| matches!(b, b'<' | b'>'))?;
                    closed(&after[end..])
                }
                _ => None,
            }
        }
    }
}

fn compared(token: &str) -> Cow<'_, str> {
    if token.starts_with('<') && !token.starts_with("<@") && !token.starts_with("<$") {
        Cow::Owned(token.to_ascii_lowercase())
    } else {
        Cow::Borrowed(token)
    }
}

pub fn is_blank(value: &str) -> bool {
    value.chars().all(|c| {
        matches!(
            c,
            '\t' | '\n'
                | '\u{0B}'
                | '\u{0C}'
                | '\r'
                | ' '
                | '\u{85}'
                | '\u{A0}'
                | '\u{1680}'
                | '\u{2000}'
                ..='\u{200D}'
                    | '\u{2028}'
                    | '\u{2029}'
                    | '\u{202F}'
                    | '\u{205F}'
                    | '\u{2060}'
                    | '\u{3000}'
                    | '\u{FEFF}'
        )
    })
}

fn unmatched<'a>(from: &[&'a str], against: &[&str]) -> Vec<&'a str> {
    let mut left: HashMap<Cow<'_, str>, i32> = HashMap::new();
    for token in against {
        *left.entry(compared(token)).or_default() += 1;
    }
    from.iter()
        .filter(|token| {
            let count = left.entry(compared(token)).or_default();
            if *count > 0 {
                *count -= 1;
                false
            } else {
                true
            }
        })
        .copied()
        .collect()
}

#[must_use]
pub fn problems(source: &str, value: &str) -> Vec<String> {
    if is_blank(value) {
        return vec!["the translation is empty".to_owned()];
    }
    let (want, have) = (tokens(source), tokens(value));
    let missing = unmatched(&want, &have);
    let unknown = unmatched(&have, &want);
    let mut out = Vec::new();
    if !missing.is_empty() {
        out.push(format!("missing token(s): {}", missing.join(", ")));
    }
    if !unknown.is_empty() {
        out.push(format!(
            "token(s) not in the English text: {}",
            unknown.join(", ")
        ));
    }
    out
}
