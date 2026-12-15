use std::convert::Infallible;

use axum::extract::{FromRequestParts, Query};
use axum::http::request::Parts;
use serde::Deserialize;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Lang(pub Option<String>);

#[derive(Deserialize)]
struct Named {
    lang: Option<String>,
}

impl<S: Send + Sync> FromRequestParts<S> for Lang {
    type Rejection = Infallible;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Infallible> {
        let lang = Query::<Named>::from_request_parts(parts, state)
            .await
            .ok()
            .and_then(|Query(named)| named.lang);
        Ok(Self(lang))
    }
}

impl Lang {
    #[must_use]
    pub fn as_deref(&self) -> Option<&str> {
        self.0.as_deref()
    }
}
