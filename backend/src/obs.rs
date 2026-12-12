//! 조위관측소 실측값 (`/api/observed/:code`).
//!
//! data.go.kr 국립해양조사원 "조위관측소 최신 관측데이터"(dtRecent)에서 관측소의 가장 최근
//! 10분 관측값(수온·기온·바람·기압·조위·염분)을 받는다. 관측소마다 10분 저장한다.
//! 관측 장비가 없는 항목은 null이다. 인증키는 KHOA와 같은 data.go.kr 키.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

const TTL: Duration = Duration::from_secs(10 * 60);
const URL: &str = "https://apis.data.go.kr/1192136/dtRecent/GetDTRecentApiService";

#[derive(Serialize, Clone, Default)]
pub struct Observed {
    /// 관측 시각 "YYYY-MM-DD HH:MM" (KST). 관측값이 없으면 빈 문자열
    pub time: String,
    /// 수온 °C
    pub water_temp: Option<f64>,
    /// 기온 °C
    pub air_temp: Option<f64>,
    /// 풍속 m/s, 순간 최대 풍속 m/s, 풍향 °
    pub wind_speed: Option<f64>,
    pub wind_gust: Option<f64>,
    pub wind_dir: Option<f64>,
    /// 기압 hPa
    pub pressure: Option<f64>,
    /// 조위 cm (기본수준면 기준)
    pub tide_level: Option<f64>,
    /// 염분 psu
    pub salinity: Option<f64>,
}

#[derive(Default)]
pub struct ObsCache {
    inner: Mutex<HashMap<String, (Instant, Observed)>>,
}

#[derive(Deserialize)]
struct Resp {
    header: Header,
    body: Option<Body>,
}
#[derive(Deserialize)]
struct Header {
    #[serde(rename = "resultCode")]
    result_code: String,
    #[serde(rename = "resultMsg")]
    result_msg: String,
}
#[derive(Deserialize)]
struct Body {
    items: Option<Items>,
}
#[derive(Deserialize)]
struct Items {
    #[serde(default)]
    item: Vec<Item>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Item {
    obsrvn_dt: Option<String>,
    wtem: Option<f64>,
    artmp: Option<f64>,
    wspd: Option<f64>,
    max_mmnt_wspd: Option<f64>,
    wndrct: Option<f64>,
    atmpr: Option<f64>,
    bsc_tdlv_hgt: Option<f64>,
    slnt_qty: Option<f64>,
}

impl ObsCache {
    pub async fn get(
        &self,
        http: &reqwest::Client,
        key: &str,
        code: &str,
    ) -> anyhow::Result<Observed> {
        if let Some((at, v)) = self.inner.lock().await.get(code) {
            if at.elapsed() < TTL {
                return Ok(v.clone());
            }
        }
        // 자정 직후에는 오늘 관측이 아직 없을 수 있어 어제까지 본다
        let today = crate::conditions::today_kst();
        let mut v = fetch(http, key, code, &today).await?;
        if v.time.is_empty() {
            if let Some(y) = yesterday(&today) {
                v = fetch(http, key, code, &y).await?;
            }
        }
        let mut map = self.inner.lock().await;
        if map.len() > 500 {
            map.retain(|_, (at, _)| at.elapsed() < TTL);
        }
        map.insert(code.to_string(), (Instant::now(), v.clone()));
        Ok(v)
    }
}

fn yesterday(ymd: &str) -> Option<String> {
    let d = chrono::NaiveDate::parse_from_str(ymd, "%Y%m%d").ok()?;
    Some(
        (d - chrono::TimeDelta::days(1))
            .format("%Y%m%d")
            .to_string(),
    )
}

async fn fetch(
    http: &reqwest::Client,
    key: &str,
    code: &str,
    ymd: &str,
) -> anyhow::Result<Observed> {
    // 키는 이미 인코딩된 값이라 그대로 붙이고, 오류 메시지에서는 URL(키)을 지운다
    let url = format!(
        "{URL}?serviceKey={key}&obsCode={code}&type=json&reqDate={ymd}&min=10&pageNo=1&numOfRows=1"
    );
    let r: Resp = http
        .get(&url)
        .send()
        .await
        .map_err(|e| e.without_url())?
        .error_for_status()
        .map_err(|e| e.without_url())?
        .json()
        .await
        .map_err(|e| e.without_url())?;
    // 03 = NO_DATA: 그날 관측이 없다
    if r.header.result_code == "03" {
        return Ok(Observed::default());
    }
    anyhow::ensure!(
        r.header.result_code == "00",
        "KHOA {}: {}",
        r.header.result_code,
        r.header.result_msg
    );
    let Some(it) = r
        .body
        .and_then(|b| b.items)
        .and_then(|i| i.item.into_iter().next())
    else {
        return Ok(Observed::default());
    };
    Ok(Observed {
        time: it.obsrvn_dt.unwrap_or_default(),
        water_temp: it.wtem,
        air_temp: it.artmp,
        wind_speed: it.wspd,
        wind_gust: it.max_mmnt_wspd,
        wind_dir: it.wndrct,
        pressure: it.atmpr,
        tide_level: it.bsc_tdlv_hgt,
        salinity: it.slnt_qty,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_latest_item() {
        let body = r#"{"header":{"resultCode":"00","resultMsg":"NORMAL_SERVICE"},"body":{"items":{"item":[{"obsvtrNm":"인천","obsrvnDt":"2026-12-12 09:50","wndrct":3.00,"wspd":4.0,"maxMmntWspd":4.0,"artmp":2.4,"atmpr":1034.1,"wtem":10.00,"bscTdlvHgt":349.0,"slntQty":30.20,"crdir":null,"crsp":null}]}}}"#;
        let r: Resp = serde_json::from_str(body).unwrap();
        let it = r
            .body
            .unwrap()
            .items
            .unwrap()
            .item
            .into_iter()
            .next()
            .unwrap();
        assert_eq!(it.obsrvn_dt.as_deref(), Some("2026-12-12 09:50"));
        assert_eq!(it.wtem, Some(10.0));
        assert_eq!(it.bsc_tdlv_hgt, Some(349.0));
    }

    #[test]
    fn steps_back_a_day() {
        assert_eq!(yesterday("20270101").as_deref(), Some("20261231"));
    }
}
