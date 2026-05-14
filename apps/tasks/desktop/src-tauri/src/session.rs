use std::fmt;

use keyring::{Entry, Error};

pub const SERVICE: &str = "dev.familymanager.tasks";
pub const ACCOUNT: &str = "session";
pub const MAX_TOKEN_BYTES: usize = 512;

#[derive(Debug, PartialEq, Eq)]
pub enum SessionError {
    Invalid,
    Unavailable,
}

impl fmt::Display for SessionError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(match self {
            SessionError::Invalid => "session token rejected",
            SessionError::Unavailable => "system keyring unavailable",
        })
    }
}

pub fn entry() -> Result<Entry, SessionError> {
    Entry::new(SERVICE, ACCOUNT).map_err(|_| SessionError::Unavailable)
}

pub fn is_token(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= MAX_TOKEN_BYTES
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
}

pub fn get(entry: &Entry) -> Result<Option<String>, SessionError> {
    match entry.get_password() {
        Ok(token) if is_token(&token) => Ok(Some(token)),
        Ok(_) | Err(Error::BadEncoding(_)) => clear(entry).map(|()| None),
        Err(Error::NoEntry) => Ok(None),
        Err(_) => Err(SessionError::Unavailable),
    }
}

pub fn set(entry: &Entry, token: &str) -> Result<(), SessionError> {
    if !is_token(token) {
        return Err(SessionError::Invalid);
    }
    entry
        .set_password(token)
        .map_err(|_| SessionError::Unavailable)
}

pub fn clear(entry: &Entry) -> Result<(), SessionError> {
    match entry.delete_credential() {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(_) => Err(SessionError::Unavailable),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use keyring::mock::MockCredential;

    fn mock_entry() -> Entry {
        Entry::new_with_credential(Box::new(MockCredential::default()))
    }

    fn fail_next(entry: &Entry, error: Error) {
        let mock: &MockCredential = entry
            .get_credential()
            .downcast_ref()
            .expect("a mock credential");
        mock.set_error(error);
    }

    fn platform_failure() -> Error {
        Error::PlatformFailure("dbus went away".into())
    }

    #[test]
    fn the_entry_name_is_fixed() {
        assert_eq!(SERVICE, "dev.familymanager.tasks");
        assert_eq!(ACCOUNT, "session");
    }

    #[test]
    fn an_empty_keyring_has_no_session() {
        assert_eq!(get(&mock_entry()), Ok(None));
    }

    #[test]
    fn a_token_round_trips_and_clears() {
        let entry = mock_entry();
        let token = "Zm9vYmFy-_0123456789abcdefghijABCDEFGHIJ";
        assert_eq!(set(&entry, token), Ok(()));
        assert_eq!(get(&entry), Ok(Some(token.to_string())));
        assert_eq!(clear(&entry), Ok(()));
        assert_eq!(get(&entry), Ok(None));
        assert_eq!(clear(&entry), Ok(()));
    }

    #[test]
    fn only_a_bounded_base64url_token_is_stored() {
        let entry = mock_entry();
        let too_long = "a".repeat(MAX_TOKEN_BYTES + 1);
        for value in [
            "",
            "has space",
            "slash/",
            "plus+",
            "pad=",
            "line\nbreak",
            "ключ",
            too_long.as_str(),
        ] {
            assert_eq!(set(&entry, value), Err(SessionError::Invalid), "{value:?}");
        }
        assert_eq!(get(&entry), Ok(None));
        assert_eq!(set(&entry, &"a".repeat(MAX_TOKEN_BYTES)), Ok(()));
    }

    #[test]
    fn a_stored_value_that_is_not_a_token_is_dropped() {
        let entry = mock_entry();
        entry.set_password("not a token").expect("mock write");
        assert_eq!(get(&entry), Ok(None));
        assert!(matches!(entry.get_password(), Err(Error::NoEntry)));
    }

    #[test]
    fn keyring_failures_surface_without_the_token() {
        let entry = mock_entry();
        let token = "secret-refresh-token";
        fail_next(&entry, platform_failure());
        let error = set(&entry, token).expect_err("set fails");
        assert_eq!(error, SessionError::Unavailable);
        assert!(!error.to_string().contains(token));

        fail_next(&entry, platform_failure());
        assert_eq!(get(&entry), Err(SessionError::Unavailable));

        fail_next(&entry, platform_failure());
        assert_eq!(clear(&entry), Err(SessionError::Unavailable));
    }

    #[test]
    fn errors_name_no_detail() {
        assert_eq!(SessionError::Invalid.to_string(), "session token rejected");
        assert_eq!(
            SessionError::Unavailable.to_string(),
            "system keyring unavailable"
        );
    }
}
