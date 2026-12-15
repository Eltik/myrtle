use std::borrow::Cow;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Seg<'a> {
    Key(Cow<'a, str>),
    Index(usize),
}

pub struct Rules<T> {
    patterns: Vec<(Vec<Option<&'static str>>, T)>,
}

impl<T> Default for Rules<T> {
    fn default() -> Self {
        Self {
            patterns: Vec::new(),
        }
    }
}

impl<T> Rules<T> {
    pub fn add(&mut self, prefix: &'static str, path: &'static str, payload: T) {
        let segs = prefix
            .split('.')
            .chain(path.split('.'))
            .filter(|s| !s.is_empty())
            .map(|s| (s != "*").then_some(s))
            .collect();
        self.patterns.push((segs, payload));
    }

    fn find(&self, path: &[Seg<'_>]) -> Option<&T> {
        self.patterns
            .iter()
            .find(|(segs, _)| {
                segs.len() == path.len()
                    && segs.iter().zip(path).all(|(want, seg)| match (want, seg) {
                        (None, _) => true,
                        (Some(lit), Seg::Key(key)) => lit == key,
                        (Some(_), Seg::Index(_)) => false,
                    })
            })
            .map(|(_, payload)| payload)
    }
}

pub fn rewrite<'m, T, F>(json: &str, rules: &Rules<T>, visit: F) -> Result<Option<String>, String>
where
    F: FnMut(&T, &[Seg<'_>], &str) -> Option<&'m str>,
{
    let mut walk = Walk {
        src: json,
        at: 0,
        path: Vec::new(),
        rules,
        visit,
        out: String::new(),
        copied: 0,
        changed: false,
    };
    walk.value()?;
    walk.ws();
    if walk.at != json.len() {
        return Err(format!("trailing bytes at {}", walk.at));
    }
    if !walk.changed {
        return Ok(None);
    }
    walk.out.push_str(&json[walk.copied..]);
    Ok(Some(walk.out))
}

struct Walk<'a, 'r, T, F> {
    src: &'a str,
    at: usize,
    path: Vec<Seg<'a>>,
    rules: &'r Rules<T>,
    visit: F,
    out: String,
    copied: usize,
    changed: bool,
}

impl<'a, 'm, T, F> Walk<'a, '_, T, F>
where
    F: FnMut(&T, &[Seg<'_>], &str) -> Option<&'m str>,
{
    fn ws(&mut self) {
        let bytes = self.src.as_bytes();
        while bytes
            .get(self.at)
            .is_some_and(|b| matches!(b, b' ' | b'\n' | b'\r' | b'\t'))
        {
            self.at += 1;
        }
    }

    fn peek(&self) -> Result<u8, String> {
        self.src
            .as_bytes()
            .get(self.at)
            .copied()
            .ok_or_else(|| "unexpected end".to_owned())
    }

    fn expect(&mut self, byte: u8) -> Result<(), String> {
        self.ws();
        if self.peek()? == byte {
            self.at += 1;
            Ok(())
        } else {
            Err(format!("expected '{}' at {}", byte as char, self.at))
        }
    }

    fn string(&mut self) -> Result<(usize, usize, bool), String> {
        let bytes = self.src.as_bytes();
        let start = self.at;
        let mut i = start + 1;
        let mut escaped = false;
        loop {
            match bytes.get(i) {
                Some(b'\\') => {
                    escaped = true;
                    i += 2;
                }
                Some(b'"') => break,
                Some(_) => i += 1,
                None => return Err("unterminated string".to_owned()),
            }
        }
        self.at = i + 1;
        Ok((start, i + 1, escaped))
    }

    fn decode(&self, start: usize, end: usize, escaped: bool) -> Result<Cow<'a, str>, String> {
        let src = self.src;
        if escaped {
            serde_json::from_str::<String>(&src[start..end])
                .map(Cow::Owned)
                .map_err(|e| e.to_string())
        } else {
            Ok(Cow::Borrowed(&src[start + 1..end - 1]))
        }
    }

    fn value(&mut self) -> Result<(), String> {
        self.ws();
        match self.peek()? {
            b'{' => {
                self.at += 1;
                self.ws();
                if self.peek()? == b'}' {
                    self.at += 1;
                    return Ok(());
                }
                loop {
                    self.ws();
                    let (start, end, escaped) = self.string()?;
                    let key = self.decode(start, end, escaped)?;
                    self.expect(b':')?;
                    self.path.push(Seg::Key(key));
                    self.value()?;
                    self.path.pop();
                    self.ws();
                    match self.peek()? {
                        b',' => self.at += 1,
                        b'}' => {
                            self.at += 1;
                            return Ok(());
                        }
                        _ => return Err(format!("bad object at {}", self.at)),
                    }
                }
            }
            b'[' => {
                self.at += 1;
                self.ws();
                if self.peek()? == b']' {
                    self.at += 1;
                    return Ok(());
                }
                let mut index = 0;
                loop {
                    self.path.push(Seg::Index(index));
                    self.value()?;
                    self.path.pop();
                    index += 1;
                    self.ws();
                    match self.peek()? {
                        b',' => self.at += 1,
                        b']' => {
                            self.at += 1;
                            return Ok(());
                        }
                        _ => return Err(format!("bad array at {}", self.at)),
                    }
                }
            }
            b'"' => {
                let (start, end, escaped) = self.string()?;
                let Some(rule) = self.rules.find(&self.path) else {
                    return Ok(());
                };
                let text = self.decode(start, end, escaped)?;
                if let Some(replacement) = (self.visit)(rule, &self.path, &text)
                    && replacement != text
                {
                    self.out.push_str(&self.src[self.copied..start]);
                    let quoted = serde_json::to_string(replacement).map_err(|e| e.to_string())?;
                    self.out.push_str(&quoted);
                    self.copied = end;
                    self.changed = true;
                }
                Ok(())
            }
            _ => {
                let bytes = self.src.as_bytes();
                while bytes.get(self.at).is_some_and(|b| {
                    !matches!(b, b',' | b'}' | b']' | b' ' | b'\n' | b'\r' | b'\t')
                }) {
                    self.at += 1;
                }
                Ok(())
            }
        }
    }
}
