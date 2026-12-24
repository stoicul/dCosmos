use dcosmos_core::{normalize_rel_path, ExtractedFileFacts};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CachedFileEntry {
    pub blake3_hex: String,
    pub mtime_ns: u128,
    pub facts: ExtractedFileFacts,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiskCachePayload {
    version: u32,
    entries: BTreeMap<String, CachedFileEntry>,
}

/// Content-addressed pure-Rust symbol cache keyed by SIMD `blake3`.
/// Avoids storing raw source files and requires zero native C SQLite compilation.
pub struct SymbolCache {
    cache_path: PathBuf,
    entries: BTreeMap<String, CachedFileEntry>,
    pub hit_count: u32,
    pub miss_count: u32,
    dirty: bool,
}

impl SymbolCache {
    pub fn default_cache_path(repo_root: &Path) -> PathBuf {
        let git_dir = repo_root.join(".git");
        if git_dir.is_dir() {
            git_dir.join("dcosmos").join("symbol-cache.json")
        } else {
            repo_root.join(".dcosmos").join("cache").join("symbol-cache.json")
        }
    }

    pub fn load(repo_root: &Path) -> Self {
        let cache_path = Self::default_cache_path(repo_root);
        let entries = fs::read_to_string(&cache_path)
            .ok()
            .and_then(|s| serde_json::from_str::<DiskCachePayload>(&s).ok())
            .filter(|p| p.version == 1)
            .map(|p| p.entries)
            .unwrap_or_default();

        Self {
            cache_path,
            entries,
            hit_count: 0,
            miss_count: 0,
            dirty: false,
        }
    }

    pub fn hash_bytes(bytes: &[u8]) -> String {
        blake3::hash(bytes).to_hex().to_string()
    }

    pub fn get_if_fresh(&mut self, rel_path: &str, blake3_hex: &str) -> Option<&ExtractedFileFacts> {
        let key = normalize_rel_path(rel_path);
        if let Some(entry) = self.entries.get(&key) {
            if entry.blake3_hex == blake3_hex {
                self.hit_count += 1;
                return Some(&entry.facts);
            }
        }
        self.miss_count += 1;
        None
    }

    pub fn get(&self, rel_path: &str) -> Option<&ExtractedFileFacts> {
        let key = normalize_rel_path(rel_path);
        self.entries.get(&key).map(|e| &e.facts)
    }

    pub fn put(&mut self, rel_path: &str, blake3_hex: String, mtime_ns: u128, facts: ExtractedFileFacts) {
        let key = normalize_rel_path(rel_path);
        self.entries.insert(
            key,
            CachedFileEntry {
                blake3_hex,
                mtime_ns,
                facts,
            },
        );
        self.dirty = true;
    }

    pub fn prune_missing(&mut self, live_paths: &std::collections::BTreeSet<String>) {
        let before = self.entries.len();
        self.entries.retain(|k, _| live_paths.contains(k));
        if self.entries.len() != before {
            self.dirty = true;
        }
    }

    pub fn all_facts(&self) -> Vec<ExtractedFileFacts> {
        self.entries.values().map(|e| e.facts.clone()).collect()
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn save(&mut self) -> std::io::Result<()> {
        if !self.dirty {
            return Ok(());
        }
        if let Some(parent) = self.cache_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let payload = DiskCachePayload {
            version: 1,
            entries: self.entries.clone(),
        };
        let bytes = serde_json::to_vec(&payload)?;
        let tmp = self.cache_path.with_extension("json.tmp");
        fs::write(&tmp, bytes)?;
        fs::rename(&tmp, &self.cache_path)?;
        self.dirty = false;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    #[test]
    fn blake3_cache_hits_and_invalidates() {
        let dir = std::env::temp_dir().join(format!("dcosmos_cache_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();

        let mut cache = SymbolCache::load(&dir);
        let h1 = SymbolCache::hash_bytes(b"pub fn alpha() {}");
        let h2 = SymbolCache::hash_bytes(b"pub fn beta() {}");
        assert!(cache.get_if_fresh("src/lib.rs", &h1).is_none());

        let mut facts = ExtractedFileFacts::default();
        facts.rel_path = "src/lib.rs".into();
        facts.language = "rust".into();
        cache.put("src/lib.rs", h1.clone(), 1, facts);
        cache.save().unwrap();

        let mut reloaded = SymbolCache::load(&dir);
        assert!(reloaded.get_if_fresh("src/lib.rs", &h1).is_some());
        assert!(reloaded.get_if_fresh("src/lib.rs", &h2).is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn warm_cache_lookup_5000_entries_is_fast() {
        let dir = std::env::temp_dir().join(format!("dcosmos_cache_bench_{}", std::process::id()));
        let mut cache = SymbolCache::load(&dir);
        let mut hashes = Vec::with_capacity(5000);
        for i in 0..5000 {
            let p = format!("crates/mod_{i}/lib.rs");
            let h = SymbolCache::hash_bytes(p.as_bytes());
            let mut f = ExtractedFileFacts::default();
            f.rel_path = p.clone();
            cache.put(&p, h.clone(), 1, f);
            hashes.push((p, h));
        }
        let t0 = Instant::now();
        for (p, h) in &hashes {
            assert!(cache.get_if_fresh(p, h).is_some());
        }
        assert!(t0.elapsed().as_millis() < 200);
    }
}
