pub mod operators;
pub mod silhouette_stats;
pub mod silhouettes;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::Serialize;
use serde::de::DeserializeOwned;
use subtle::ConstantTimeEq;

use crate::AppError;
use crate::cache::hmac_hex;

pub(crate) fn sign_payload<T: Serialize>(secret: &str, context: &str, payload: &T) -> String {
    let body = URL_SAFE_NO_PAD.encode(serde_json::to_vec(payload).unwrap_or_default());
    format!("{body}.{}", signature(secret, context, &body))
}

fn signature(secret: &str, context: &str, body: &str) -> String {
    hmac_hex(secret.as_bytes(), format!("{context}{body}").as_bytes())
}

pub(crate) fn verify_payload<T: DeserializeOwned>(
    secret: &str,
    context: &str,
    token: &str,
) -> Result<T, AppError> {
    let malformed = || AppError::bad_request("the run token is malformed");
    let (body, presented) = token.split_once('.').ok_or_else(malformed)?;
    let expected = signature(secret, context, body);
    if !bool::from(expected.as_bytes().ct_eq(presented.as_bytes())) {
        return Err(AppError::bad_request(
            "the run token's signature does not match",
        ));
    }
    let bytes = URL_SAFE_NO_PAD.decode(body).map_err(|_| malformed())?;
    serde_json::from_slice(&bytes).map_err(|_| malformed())
}
