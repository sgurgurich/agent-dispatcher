use anyhow::Result;
use keyring::Entry;

const SERVICE: &str = "com.gurgurich.agentmanager";
const KEY: &str = "anthropic_api_key";

fn entry() -> Result<Entry> {
    Ok(Entry::new(SERVICE, KEY)?)
}

pub fn set_api_key(value: &str) -> Result<()> {
    entry()?.set_password(value)?;
    Ok(())
}

pub fn get_api_key() -> Result<Option<String>> {
    match entry()?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.into()),
    }
}

pub fn clear_api_key() -> Result<()> {
    match entry()?.delete_credential() {
        Ok(_) => Ok(()),
        Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.into()),
    }
}
