//! Leaving an evicted file evicted when this run would write the same bytes back.
//!
//! With eviction on, `asset-sync` truncates every file the bucket holds to 0 bytes (a STUB)
//! and records its size and MD5 in `<output>/.asset-sync.json`. An extract rewrites the
//! whole tree, so each run put all of it back on disk only for the sync after it to hash it,
//! find it unchanged and truncate it again. On 2026-12-24 that round trip no longer fit: EN
//! needed 26.54 GiB plus the 5 GiB margin with 28.06 GiB free, and the watcher refused.
//!
//! So with `extract --keep-stubs`, a write whose target is a stub and whose bytes have the
//! recorded size and MD5 is not made. The stub's mtime is bumped to now instead, because the
//! orphan sweep (`assets/orphans.mjs`) deletes every file the run did not write. What is left
//! is what the sync would have left: a 0-byte file whose record says the bucket has the bytes.
//!
//! ONLY FOR FILES NOTHING READS BACK DURING THE RUN, which makes two [`Kind`]s:
//!
//! - `audio`: every clip but the music `.ogg`s ([`super::music_m4a::is_music_source`]), which
//!   the `.m4a` pass fingerprints after the export: a stub would read as a changed clip.
//! - `textures`: every PNG under `textures/`. The alpha merge and the masks work on decoded
//!   pixels in memory, never on the exported files. The one reader is the parked backdrop
//!   matcher (`DYNCHAR_BD_DERIVE`, measurement runs only), so that variable turns this kind off.
//!
//! Spine files are not routed here: later passes open their pages, skeletons and scene JSONs.
//!
//! Everything unexpected falls back to a plain write: no manifest, no record, a file that has
//! bytes, a touch that fails.

use std::collections::HashMap;
use std::fs::{self, File};
use std::io;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering};
use std::time::SystemTime;

use md5::{Digest, Md5};
use serde::Deserialize;

/// `asset-sync`'s manifest (backend/crates/storage, `MANIFEST_NAME`).
const MANIFEST: &str = ".asset-sync.json";

/// What `--keep-stubs` may leave evicted.
#[derive(Debug, Clone, Copy, PartialEq, Eq, clap::ValueEnum)]
pub enum Kind {
    /// Voice and SFX, not music
    Audio,
    /// PNGs under `textures/`
    Textures,
}

impl Kind {
    fn covers(self, rel: &str) -> bool {
        match self {
            Self::Audio => rel.starts_with("audio/") && !super::music_m4a::is_music_source(rel),
            Self::Textures => {
                rel.strip_prefix("textures/")
                    .and_then(|r| r.strip_suffix(".png"))
                    .is_some()
                    && std::env::var_os("DYNCHAR_BD_DERIVE").is_none()
            }
        }
    }
}

#[derive(Deserialize)]
struct Manifest {
    #[serde(default)]
    prefix: String,
    #[serde(default)]
    objects: HashMap<String, Record>,
}

#[derive(Deserialize)]
struct Record {
    size: u64,
    md5: String,
    #[serde(default)]
    evicted: bool,
}

/// The stubs a run may leave alone, by path relative to the output tree.
#[derive(Debug, Default)]
pub struct Stubs {
    output: PathBuf,
    records: HashMap<String, (u64, [u8; 16])>,
    kept: AtomicUsize,
    kept_bytes: AtomicU64,
}

static STUBS: OnceLock<Stubs> = OnceLock::new();

impl Stubs {
    /// The evicted records of `output`'s manifest that `kinds` cover. Empty when there is none
    /// to read.
    #[must_use]
    pub fn load(output: &Path, kinds: &[Kind]) -> Self {
        let mut stubs = Self {
            output: output.to_path_buf(),
            ..Self::default()
        };
        let Ok(raw) = fs::read(output.join(MANIFEST)) else {
            return stubs;
        };
        let manifest: Manifest = match serde_json::from_slice(&raw) {
            Ok(m) => m,
            Err(e) => {
                eprintln!("stubs: warning: {MANIFEST} is unreadable ({e}); writing every file");
                return stubs;
            }
        };
        let Some(server) = output.file_name().and_then(|n| n.to_str()) else {
            return stubs;
        };
        // Key = `[prefix/]<server>/<rel>` (backend/crates/storage/src/key.rs).
        let head = if manifest.prefix.is_empty() {
            format!("{server}/")
        } else {
            format!("{}/{server}/", manifest.prefix)
        };
        stubs.records = manifest
            .objects
            .into_iter()
            .filter(|(_, r)| r.evicted && r.size > 0)
            .filter_map(|(key, r)| {
                let rel = key.strip_prefix(&head)?;
                if !kinds.iter().any(|k| k.covers(rel)) {
                    return None;
                }
                Some((rel.to_owned(), (r.size, parse_md5(&r.md5)?)))
            })
            .collect();
        stubs
    }

    /// Whether `path` is a stub on record, so its bytes are worth having in memory to compare.
    fn is_stub(&self, path: &Path) -> bool {
        self.rel(path)
            .is_some_and(|r| self.records.contains_key(&r))
            && fs::metadata(path).is_ok_and(|m| m.is_file() && m.len() == 0)
    }

    /// Whether `path` is a stub of exactly `bytes`, left in place with its mtime bumped.
    fn keep(&self, path: &Path, bytes: &[u8]) -> bool {
        let Some(rel) = self.rel(path) else {
            return false;
        };
        let Some((size, md5)) = self.records.get(&rel) else {
            return false;
        };
        // The cheap tests first: a hash is only taken when it can decide something.
        if *size != bytes.len() as u64
            || !fs::metadata(path).is_ok_and(|m| m.is_file() && m.len() == 0)
            || Md5::digest(bytes).as_slice() != md5
        {
            return false;
        }
        let touched = File::options()
            .write(true)
            .open(path)
            .and_then(|f| f.set_modified(SystemTime::now()))
            .is_ok();
        if touched {
            self.kept.fetch_add(1, Ordering::Relaxed);
            self.kept_bytes.fetch_add(*size, Ordering::Relaxed);
        }
        touched
    }

    fn rel(&self, path: &Path) -> Option<String> {
        let rel = path.strip_prefix(&self.output).ok()?;
        let parts: Option<Vec<&str>> = rel.components().map(|c| c.as_os_str().to_str()).collect();
        Some(parts?.join("/"))
    }

    /// Files left as stubs, and the bytes that were not written for them.
    #[must_use]
    pub fn kept(&self) -> (usize, u64) {
        (
            self.kept.load(Ordering::Relaxed),
            self.kept_bytes.load(Ordering::Relaxed),
        )
    }
}

fn parse_md5(hex: &str) -> Option<[u8; 16]> {
    if hex.len() != 32 || !hex.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    u128::from_str_radix(hex, 16).ok().map(u128::to_be_bytes)
}

/// Turn `--keep-stubs` on for this process: [`write`] leaves matching stubs under `output`.
/// Until it is called, [`write`] is [`super::failures::write`].
pub fn enable(output: &Path, kinds: &[Kind]) {
    let stubs = STUBS.get_or_init(|| Stubs::load(output, kinds));
    println!(
        "Keeping evicted files that did not change ({} stub(s) on record)",
        stubs.records.len()
    );
}

/// Whether [`write`] could leave `path` evicted. A caller that streams its output encodes to
/// memory for such a path and streams every other.
#[must_use]
pub fn is_stub(path: &Path) -> bool {
    STUBS.get().is_some_and(|s| s.is_stub(path))
}

/// [`Stubs::kept`] for this process, or `None` when `--keep-stubs` is off.
#[must_use]
pub fn kept() -> Option<(usize, u64)> {
    STUBS.get().map(Stubs::kept)
}

/// Whether `path` is a stub of exactly `contents`. When it is, it now looks freshly written and
/// the caller must not write it.
#[must_use]
pub fn keep(path: &Path, contents: &[u8]) -> bool {
    STUBS.get().is_some_and(|s| s.keep(path, contents))
}

/// [`super::failures::write`], unless `path` is a stub of exactly these bytes.
///
/// # Errors
/// Whatever `std::fs::write` returns.
pub fn write(path: &Path, contents: &[u8]) -> io::Result<()> {
    if keep(path, contents) {
        return Ok(());
    }
    super::failures::write(path, contents)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    const VOICE: &str = "audio/audio/sound_beta_2/voice/char_002/cn_001.ogg";
    const MUSIC: &str = "audio/audio/sound_beta_2/music/act1/m_a_loop.ogg";

    /// A tree named `en` whose manifest marks `files` as evicted copies of `bytes`.
    fn tree(tag: &str, prefix: &str, bytes: &[u8], files: &[&str]) -> PathBuf {
        let root =
            std::env::temp_dir().join(format!("unpacker-stubs-{tag}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let out = root.join("en");
        let md5: String = Md5::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let head = if prefix.is_empty() {
            String::new()
        } else {
            format!("{prefix}/")
        };
        let mut objects = serde_json::Map::new();
        for rel in files {
            let path = out.join(rel);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, b"").unwrap();
            File::options()
                .write(true)
                .open(&path)
                .unwrap()
                .set_modified(SystemTime::now() - Duration::from_secs(3600))
                .unwrap();
            objects.insert(
                format!("{head}en/{rel}"),
                serde_json::json!({ "size": bytes.len(), "md5": md5, "etag": md5, "evicted": true }),
            );
        }
        let manifest = serde_json::json!({ "version": 2, "bucket": "b", "prefix": prefix, "objects": objects });
        fs::write(out.join(MANIFEST), manifest.to_string()).unwrap();
        out
    }

    #[test]
    fn a_stub_of_the_same_bytes_stays_empty_and_looks_freshly_written() {
        for (tag, prefix) in [("same", "myrtle"), ("noprefix", "")] {
            let out = tree(tag, prefix, b"OggS voice", &[VOICE]);
            let start = SystemTime::now();
            let stubs = Stubs::load(&out, &[Kind::Audio]);
            let path = out.join(VOICE);
            assert!(stubs.keep(&path, b"OggS voice"));
            let meta = fs::metadata(&path).unwrap();
            assert_eq!(meta.len(), 0);
            // The orphan sweep keeps a file only when its mtime is not older than the run.
            assert!(meta.modified().unwrap() + Duration::from_secs(2) >= start);
            assert_eq!(stubs.kept(), (1, 10));
            fs::remove_dir_all(out.parent().unwrap()).unwrap();
        }
    }

    #[test]
    fn changed_bytes_are_written_even_at_the_same_size() {
        let out = tree("changed", "myrtle", b"OggS voice", &[VOICE]);
        let stubs = Stubs::load(&out, &[Kind::Audio]);
        assert!(!stubs.keep(&out.join(VOICE), b"OggS VOICE"));
        assert!(!stubs.keep(&out.join(VOICE), b"OggS a longer voice"));
        assert_eq!(stubs.kept(), (0, 0));
        fs::remove_dir_all(out.parent().unwrap()).unwrap();
    }

    #[test]
    fn a_file_that_has_bytes_or_no_record_or_is_gone_is_written() {
        let out = tree("notstub", "myrtle", b"OggS voice", &[VOICE]);
        let stubs = Stubs::load(&out, &[Kind::Audio]);
        let unrecorded = out.join("audio/audio/other.ogg");
        fs::write(&unrecorded, b"").unwrap();
        assert!(!stubs.keep(&unrecorded, b"OggS voice"));
        fs::write(out.join(VOICE), b"OggS voice").unwrap();
        assert!(!stubs.keep(&out.join(VOICE), b"OggS voice"));
        fs::remove_file(out.join(VOICE)).unwrap();
        assert!(!stubs.keep(&out.join(VOICE), b"OggS voice"));
        fs::remove_dir_all(out.parent().unwrap()).unwrap();
    }

    #[test]
    fn textures_are_kept_only_when_asked_for() {
        let png = "textures/chararts/char_002/a[alpha].png";
        let json = "textures/avg/characters/x/hub.json";
        let spine = "spine/DynIllust/a/a.png";
        let out = tree("textures", "myrtle", b"PNG", &[png, json, spine, VOICE]);
        let stubs = Stubs::load(&out, &[Kind::Textures]);
        assert!(stubs.is_stub(&out.join(png)));
        assert!(stubs.keep(&out.join(png), b"PNG"));
        for other in [json, spine, VOICE] {
            assert!(!stubs.is_stub(&out.join(other)), "{other}");
            assert!(!stubs.keep(&out.join(other), b"PNG"), "{other}");
        }
        fs::write(out.join(png), b"PNG").unwrap();
        assert!(!stubs.is_stub(&out.join(png)));
        fs::remove_dir_all(out.parent().unwrap()).unwrap();
    }

    #[test]
    fn music_sources_and_other_roots_are_never_kept() {
        let texture = "textures/chararts/a.png";
        let out = tree("music", "myrtle", b"OggS", &[MUSIC, texture]);
        let stubs = Stubs::load(&out, &[Kind::Audio]);
        assert!(!stubs.keep(&out.join(MUSIC), b"OggS"));
        assert!(!stubs.keep(&out.join(texture), b"OggS"));
        fs::remove_dir_all(out.parent().unwrap()).unwrap();
    }

    #[test]
    fn no_manifest_keeps_nothing() {
        let stubs = Stubs::load(Path::new("/nonexistent/en"), &[Kind::Audio]);
        assert!(!stubs.keep(Path::new("/nonexistent/en").join(VOICE).as_path(), b"x"));
    }
}
