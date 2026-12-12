//! 기상청 기상특보 현황 (`/api/warnings`).
//!
//! data.go.kr 기상청 기상특보 조회서비스의 특보현황(getPwnStatus)을 받아
//! "o 풍랑주의보 : 구역, 구역" 줄을 종류별 구역 목록으로 나눠 준다. 10분 저장한다.
//! 인증키는 KHOA와 같은 data.go.kr 키(KHOA_SERVICE_KEY, 이미 URL 인코딩된 값)를 쓴다.

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

const TTL: Duration = Duration::from_secs(10 * 60);
const URL: &str = "https://apis.data.go.kr/1360000/WthrWrnInfoService/getPwnStatus";

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Warning {
    /// "풍랑주의보", "강풍경보", "풍랑 예비특보" 등
    pub kind: String,
    /// "동해중부안쪽먼바다" 같은 특보구역 이름
    pub zones: Vec<String>,
}

#[derive(Serialize, Clone)]
pub struct Warnings {
    /// 발표 시각 (YYYYMMDDHHMM)
    pub issued: String,
    /// 발효 시각 (YYYYMMDDHHMM)
    pub effective: String,
    pub warnings: Vec<Warning>,
    /// 기타 안내문 (해제 예고 등)
    pub note: String,
}

#[derive(Default)]
pub struct WarnCache {
    inner: Mutex<Option<(Instant, Warnings)>>,
}

#[derive(Deserialize)]
struct Resp {
    response: Inner,
}
#[derive(Deserialize)]
struct Inner {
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
    items: Items,
}
#[derive(Deserialize)]
struct Items {
    item: Vec<serde_json::Map<String, serde_json::Value>>,
}

/// "o 풍랑주의보 : 동해중부안쪽먼바다, 동해중부바깥먼바다" 같은 줄들을 나눈다. "o 없음"은 건너뛴다
pub fn parse_lines(text: &str) -> Vec<Warning> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim().trim_start_matches('o').trim();
            let (kind, zones) = line.split_once(':')?;
            let zones: Vec<String> = zones
                .split(',')
                .map(|z| z.trim().trim_end_matches('.').to_string())
                .filter(|z| !z.is_empty() && z != "없음")
                .collect();
            let kind = kind.trim().to_string();
            (!kind.is_empty() && !zones.is_empty()).then_some(Warning { kind, zones })
        })
        .collect()
}

fn as_text(v: Option<&serde_json::Value>) -> String {
    match v {
        Some(serde_json::Value::String(s)) => s.clone(),
        Some(serde_json::Value::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

impl WarnCache {
    pub async fn get(&self, http: &reqwest::Client, key: &str) -> anyhow::Result<Warnings> {
        let mut guard = self.inner.lock().await;
        if let Some((at, w)) = guard.as_ref() {
            if at.elapsed() < TTL {
                return Ok(w.clone());
            }
        }
        let w = fetch(http, key).await?;
        *guard = Some((Instant::now(), w.clone()));
        Ok(w)
    }
}

async fn fetch(http: &reqwest::Client, key: &str) -> anyhow::Result<Warnings> {
    // 키는 이미 인코딩된 값이라 그대로 붙인다 (다시 인코딩하면 "등록되지 않은 키"가 된다)
    let url = format!("{URL}?serviceKey={key}&numOfRows=10&pageNo=1&dataType=JSON");
    // 오류 메시지에 URL(인증키 포함)이 들어가지 않게 without_url()로 지운다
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
    let h = r.response.header;
    // 03 = NO_DATA: 발효 중인 특보가 없다
    if h.result_code == "03" {
        return Ok(Warnings {
            issued: String::new(),
            effective: String::new(),
            warnings: vec![],
            note: String::new(),
        });
    }
    anyhow::ensure!(
        h.result_code == "00",
        "KMA {}: {}",
        h.result_code,
        h.result_msg
    );
    let item = r
        .response
        .body
        .and_then(|b| b.items.item.into_iter().next())
        .ok_or_else(|| anyhow::anyhow!("KMA: empty item"))?;
    // t1~t9: 특보 종류별 현황 줄 (어느 칸에 오든 같은 형식이라 모두 읽는다)
    let mut keys: Vec<&String> = item
        .keys()
        .filter(|k| k.starts_with('t') && k[1..].chars().all(|c| c.is_ascii_digit()) && k.len() > 1)
        .collect();
    keys.sort();
    let warnings = keys
        .iter()
        .flat_map(|k| parse_lines(&as_text(item.get(*k))))
        .collect();
    Ok(Warnings {
        issued: as_text(item.get("tmFc")),
        effective: as_text(item.get("tmEf")),
        warnings,
        note: as_text(item.get("other")).trim().to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_status_lines() {
        let w = parse_lines(
            "o 풍랑주의보 : 동해남부북쪽안쪽먼바다, 동해중부바깥먼바다\r\no 강풍주의보 : 울릉도.독도\r\n",
        );
        assert_eq!(
            w,
            vec![
                Warning {
                    kind: "풍랑주의보".into(),
                    zones: vec!["동해남부북쪽안쪽먼바다".into(), "동해중부바깥먼바다".into()]
                },
                Warning {
                    kind: "강풍주의보".into(),
                    zones: vec!["울릉도.독도".into()]
                },
            ]
        );
    }

    #[test]
    fn skips_none() {
        assert!(parse_lines("o 없음").is_empty());
        assert!(parse_lines("").is_empty());
    }
}
