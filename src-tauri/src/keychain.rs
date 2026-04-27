use anyhow::Result;
use keyring::Entry;

const SERVICE: &str = "com.gurgurich.agentmanager";

pub const API_KEY: &str = "anthropic_api_key";
pub const OAUTH_TOKEN: &str = "claude_code_oauth_token";
pub const AUTH_MODE: &str = "auth_mode";

fn entry(key: &str) -> Result<Entry> {
    Ok(Entry::new(SERVICE, key)?)
}

pub fn set(key: &str, value: &str) -> Result<()> {
    entry(key)?.set_password(value)?;
    Ok(())
}

pub fn get(key: &str) -> Result<Option<String>> {
    match entry(key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn clear(key: &str) -> Result<()> {
    match entry(key)?.delete_credential() {
        Ok(_) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}
