//! 지점 이름 ("군산", "대전", "군산 앞바다").
//!
//! 육지는 V-WORLD 주소 찾기(역지오코딩)에서 시·군 이름만 뽑는다. 바다는 주소가 없으므로
//! 가장 가까운 관측소가 있는 시·군 이름에 "앞바다"(30km 이내) / "먼바다"를 붙인다.
//! 관측소의 시·군 이름은 한 번 찾으면 계속 기억한다.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

use crate::stations::{self, Station};

const NEAR_SEA_KM: f64 = 30.0;
/// 지점 이름은 약 1km(0.01°) 칸 단위로 하루 동안 기억한다 (날씨 칸 10km보다 촘촘하게)
const PLACE_TTL: Duration = Duration::from_secs(24 * 60 * 60);
const MAX_PLACES: usize = 5000;

#[derive(Serialize, Clone, Default)]
pub struct Place {
    /// "군산", "대전", "군산 앞바다". 찾지 못하면 None
    pub name: Option<String>,
    /// V-WORLD 주소가 있으면 육지 (바다 예보 격자가 내륙까지 값을 주는 경우가 있어 이걸로 판단)
    pub on_land: bool,
}

pub struct PlaceLookup {
    key: Option<String>,
    domain: String,
    /// 관측소 코드 → 시·군 이름
    station_names: Mutex<HashMap<&'static str, String>>,
    /// 0.01° 칸 → 지점 이름
    places: Mutex<HashMap<(i32, i32), (Instant, Place)>>,
}

#[derive(Deserialize)]
struct Resp {
    response: Inner,
}
#[derive(Deserialize)]
struct Inner {
    status: String,
    #[serde(default)]
    result: Vec<Item>,
}
#[derive(Deserialize)]
struct Item {
    structure: Structure,
}
#[derive(Deserialize)]
struct Structure {
    #[serde(default)]
    level1: String,
    #[serde(default)]
    level2: String,
}

/// 시·도(level1)와 시·군·구(level2)에서 짧은 이름: 광역·특별시는 시·도 이름("대전"),
/// 그 밖에는 시·군 이름("군산", "태안"). "수원시 장안구"처럼 구가 붙으면 시까지만.
pub fn short_name(level1: &str, level2: &str) -> Option<String> {
    let l1 = level1.trim();
    if l1.ends_with("광역시") || l1.ends_with("특별시") || l1.ends_with("특별자치시") {
        let base = l1
            .trim_end_matches("특별자치시")
            .trim_end_matches("광역시")
            .trim_end_matches("특별시");
        return (!base.is_empty()).then(|| base.to_string());
    }
    let first = level2.split_whitespace().next().unwrap_or("");
    let base = first.trim_end_matches('시').trim_end_matches('군');
    if !base.is_empty() && first != base {
        return Some(base.to_string());
    }
    // 시·군을 못 찾으면 도 이름이라도 ("제주특별자치도" → "제주")
    let doname = l1
        .trim_end_matches("특별자치도")
        .trim_end_matches("도");
    (!doname.is_empty()).then(|| doname.to_string())
}

pub fn distance_km(a_lat: f64, a_lon: f64, b_lat: f64, b_lon: f64) -> f64 {
    let r = 6371.0;
    let (la1, la2) = (a_lat.to_radians(), b_lat.to_radians());
    let dla = (b_lat - a_lat).to_radians();
    let dlo = (b_lon - a_lon).to_radians();
    let h = (dla / 2.0).sin().powi(2) + la1.cos() * la2.cos() * (dlo / 2.0).sin().powi(2);
    2.0 * r * h.sqrt().asin()
}

fn nearest_station(lat: f64, lon: f64) -> (&'static Station, f64) {
    stations::ALL
        .iter()
        .map(|s| (s, distance_km(lat, lon, s.lat, s.lon)))
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .expect("station list is not empty")
}

impl PlaceLookup {
    pub fn new(key: Option<String>, domain: String) -> Self {
        Self {
            key: key.filter(|k| !k.trim().is_empty()),
            domain,
            station_names: Mutex::new(HashMap::new()),
            places: Mutex::new(HashMap::new()),
        }
    }

    /// 누른 좌표 그대로(0.01° 칸으로 기억) 지점 이름과 육지 여부
    pub async fn place(&self, http: &reqwest::Client, lat: f64, lon: f64) -> Place {
        let key = ((lat * 100.0).round() as i32, (lon * 100.0).round() as i32);
        if let Some((at, p)) = self.places.lock().await.get(&key) {
            if at.elapsed() < PLACE_TTL {
                return p.clone();
            }
        }
        let p = self.lookup(http, lat, lon).await;
        let mut map = self.places.lock().await;
        if map.len() >= MAX_PLACES {
            map.retain(|_, (at, _)| at.elapsed() < PLACE_TTL);
            if map.len() >= MAX_PLACES {
                map.clear();
            }
        }
        map.insert(key, (Instant::now(), p.clone()));
        p
    }

    /// V-WORLD 주소 찾기. 바다처럼 주소가 없으면 Ok(None)
    async fn region_at(&self, http: &reqwest::Client, lat: f64, lon: f64) -> anyhow::Result<Option<String>> {
        let Some(key) = &self.key else { return Ok(None) };
        let url = format!(
            "https://api.vworld.kr/req/address?service=address&request=getAddress&version=2.0\
             &crs=epsg:4326&point={lon},{lat}&format=json&type=parcel&key={key}&domain={}",
            self.domain
        );
        // URL에 V-WORLD 키가 들어 있으므로 오류(로그)에서 URL을 지운다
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
        if r.response.status != "OK" {
            return Ok(None);
        }
        Ok(r
            .response
            .result
            .first()
            .and_then(|i| short_name(&i.structure.level1, &i.structure.level2)))
    }

    /// 지점 이름. 실패하면 name None (화면은 "선택한 지점"으로 보여 준다)
    async fn lookup(&self, http: &reqwest::Client, lat: f64, lon: f64) -> Place {
        match self.region_at(http, lat, lon).await {
            Ok(Some(n)) => return Place { name: Some(n), on_land: true },
            Ok(None) => {}
            Err(e) => {
                tracing::warn!("vworld address failed: {e}");
                return Place::default();
            }
        }
        // 바다: 가장 가까운 관측소가 있는 시·군
        let (st, km) = nearest_station(lat, lon);
        let cached = self.station_names.lock().await.get(st.code).cloned();
        let town = match cached {
            Some(n) => n,
            None => {
                let n = self
                    .region_at(http, st.lat, st.lon)
                    .await
                    .ok()
                    .flatten()
                    .unwrap_or_else(|| st.name.to_string());
                self.station_names.lock().await.insert(st.code, n.clone());
                n
            }
        };
        Place {
            name: Some(format!("{town} {}", if km <= NEAR_SEA_KM { "앞바다" } else { "먼바다" })),
            on_land: false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shortens_region_names() {
        assert_eq!(short_name("전북특별자치도", "군산시").as_deref(), Some("군산"));
        assert_eq!(short_name("충청남도", "태안군").as_deref(), Some("태안"));
        assert_eq!(short_name("대전광역시", "서구").as_deref(), Some("대전"));
        assert_eq!(short_name("서울특별시", "중구").as_deref(), Some("서울"));
        assert_eq!(short_name("세종특별자치시", "").as_deref(), Some("세종"));
        assert_eq!(short_name("경기도", "수원시 장안구").as_deref(), Some("수원"));
        assert_eq!(short_name("제주특별자치도", "제주시").as_deref(), Some("제주"));
        assert_eq!(short_name("제주특별자치도", "").as_deref(), Some("제주"));
    }

    #[test]
    fn finds_nearest_station() {
        // 군산 관측소 바로 옆
        let (s, km) = nearest_station(35.975, 126.56);
        assert!(km < 10.0, "{} {km}", s.name);
    }
}
