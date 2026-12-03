use myrtle_db::repos::i18n;
use serde::{Deserialize, Serialize};

use crate::policy::{Action, Resource, Subject};
use crate::{AppContext, AppError};

#[derive(Debug, Deserialize)]
pub struct RecordLocaleRequest {
    pub locale: String,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct LocaleUsage {
    pub locale: String,
    #[ts(type = "number")]
    pub users: i64,
}

#[derive(Debug, Serialize, ts_rs::TS)]
#[ts(export)]
pub struct LocaleUsageResponse {
    /// Accounts whose recorded locale is enabled, the denominator of every share
    #[ts(type = "number")]
    pub total: i64,
    pub locales: Vec<LocaleUsage>,
}

pub async fn record_locale(
    ctx: &AppContext,
    subject: &Subject,
    request: &RecordLocaleRequest,
) -> Result<(), AppError> {
    let (Some(user), Some(_)) = (subject.user_id(), subject.uid()) else {
        return Err(AppError::Unauthorized);
    };
    i18n::set_user_locale(&mut *ctx.db.conn().await?, user, &request.locale).await?;
    Ok(())
}

pub async fn locale_usage(
    ctx: &AppContext,
    subject: &Subject,
) -> Result<LocaleUsageResponse, AppError> {
    ctx.policy
        .require(subject, Action::ViewSiteStats, &Resource::Site)?;
    let rows = i18n::locale_usage(&mut *ctx.db.conn().await?).await?;
    Ok(LocaleUsageResponse {
        total: rows.iter().map(|r| r.users).sum(),
        locales: rows
            .into_iter()
            .map(|r| LocaleUsage {
                locale: r.code,
                users: r.users,
            })
            .collect(),
    })
}
