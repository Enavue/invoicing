//! Portable snapshot format v1. Only ciphertext is staged on disk.
use crate::{money::Result, store::Database};
use ring::{
    aead, pbkdf2,
    rand::{SecureRandom, SystemRandom},
};
use rusqlite::Connection;
use serde_json::{json, Value};
use std::{
    io::{Read, Write},
    num::NonZeroU32,
    path::Path,
};

pub(crate) const MAGIC: &[u8; 8] = b"ENAVUE01";
pub(crate) const LIMIT: usize = 64 * 1024 * 1024;
const INVALID: &str = "Cannot unlock backup. Check the passphrase and file.";
const FAILED: &str = "Cannot create encrypted backup. Check storage space and permissions.";
const LARGE: &str = "Encrypted backup limit is 64 MiB. Archive records before continuing.";
pub(crate) fn key(input: &Value, salt: &[u8]) -> Result<aead::LessSafeKey> {
    workspace_key(&derive(input, salt)?)
}
pub(crate) fn derive(input: &Value, salt: &[u8]) -> Result<[u8; 32]> {
    let phrase = input["phrase"]
        .as_str()
        .filter(|s| s.trim().chars().count() >= 12 && s.len() <= 512)
        .ok_or("Use a passphrase of at least 12 characters.")?;
    let mut key = [0u8; 32];
    pbkdf2::derive(
        pbkdf2::PBKDF2_HMAC_SHA256,
        NonZeroU32::new(600_000).unwrap(),
        salt,
        phrase.as_bytes(),
        &mut key,
    );
    Ok(key)
}
pub(crate) fn workspace_key(key: &[u8]) -> Result<aead::LessSafeKey> {
    let k = aead::UnboundKey::new(&aead::AES_256_GCM, key).map_err(|_| INVALID)?;
    Ok(aead::LessSafeKey::new(k))
}

pub fn save(db: &mut Database, folder: &Path, input: &Value) -> Result<Value> {
    let mut salt = [0; 16];
    let mut nonce = [0; 12];
    let random = SystemRandom::new();
    random.fill(&mut salt).map_err(|_| FAILED)?;
    random.fill(&mut nonce).map_err(|_| FAILED)?;
    let key = key(input, &salt)?;
    let tx = db.0.transaction().map_err(|_| FAILED)?;
    let size: i64 = tx
        .query_row(
            "SELECT page_count*page_size FROM pragma_page_count,pragma_page_size",
            [],
            |r| r.get(0),
        )
        .map_err(|_| FAILED)?;
    if size > LIMIT as i64 {
        return Err(LARGE);
    }
    let mut bytes = tx.serialize("main").map_err(|_| FAILED)?.to_vec();
    tx.commit().map_err(|_| FAILED)?;
    if bytes.len() > LIMIT {
        return Err(LARGE);
    }
    key.seal_in_place_append_tag(
        aead::Nonce::assume_unique_for_key(nonce),
        aead::Aad::from(MAGIC),
        &mut bytes,
    )
    .map_err(|_| FAILED)?;
    std::fs::create_dir_all(folder).map_err(|_| FAILED)?;
    let mut file = tempfile::NamedTempFile::new_in(folder).map_err(|_| FAILED)?;
    for part in [MAGIC.as_slice(), &salt, &nonce, &bytes] {
        file.write_all(part).map_err(|_| FAILED)?;
    }
    file.as_file().sync_all().map_err(|_| FAILED)?;
    drop(bytes);
    let source = Database(open(file.path(), input)?, None);
    let canonical = Database::open(Path::new(":memory:")).map_err(|_| FAILED)?;
    crate::recovery::validate(&source, &canonical)?;
    let path = folder.join(format!("Enavue-{}.enavue", uuid::Uuid::new_v4()));
    file.persist_noclobber(&path).map_err(|_| FAILED)?;
    Ok(json!(path))
}

pub fn open(path: &Path, input: &Value) -> Result<Connection> {
    let mut file = std::fs::File::open(path).map_err(|_| INVALID)?;
    let mut magic = [0; 8];
    let mut salt = [0; 16];
    let mut nonce = [0; 12];
    for part in [&mut magic[..], &mut salt, &mut nonce] {
        file.read_exact(part).map_err(|_| INVALID)?;
    }
    if &magic != MAGIC && &magic != crate::access::MAGIC {
        return Err(INVALID);
    }
    let mut bytes = Vec::new();
    file.take((LIMIT + 17) as u64)
        .read_to_end(&mut bytes)
        .map_err(|_| INVALID)?;
    if bytes.len() > LIMIT + 16 {
        return Err(INVALID);
    }
    let plain = key(input, &salt)?
        .open_in_place(
            aead::Nonce::assume_unique_for_key(nonce),
            aead::Aad::from(&magic),
            &mut bytes,
        )
        .map_err(|_| INVALID)?;
    if !plain.starts_with(b"SQLite format 3\0") {
        return Err(INVALID);
    }
    let mut conn = Connection::open_in_memory().map_err(|_| INVALID)?;
    conn.deserialize_read_exact("main", &plain[..], plain.len(), true)
        .map_err(|_| INVALID)?;
    conn.execute_batch("PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY;")
        .map_err(|_| INVALID)?;
    Ok(conn)
}
