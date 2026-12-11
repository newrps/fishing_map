//! 지도 아무 곳의 날씨·바다 정보 (`/api/conditions-at?lat=&lon=`).
//!
//! 관측소와 같은 Open-Meteo 예보를 임의 좌표로 부른다. Open-Meteo는 무료 하루 1만 회라,
//! 좌표를 0.1°(약 10km) 단위로 반올림해 같은 칸이면 30분 동안 저장해 둔 값을 준다.
//! 우리나라 주변 바다 범위 밖 좌표는 받지 않는다.

use std::collections::HashMap;
use std::time::{Duration, Instant};

use serde::Serialize;
use tokio::sync::Mutex;

use crate::conditions::{self, Conditions};

const TTL: Duration = Duration::from_secs(30 * 60);
const MAX_ENTRIES: usize = 2000;
pub const LAT_RANGE: (f64, f64) = (30.0, 42.0);
pub const LON_RANGE: (f64, f64) = (120.0, 135.0);

#[derive(Serialize, Clone)]
pub struct PointConditions {
    /// 실제로 조회한(반올림된) 좌표
    pub lat: f64,
    pub lon: f64,
    pub conditions: Conditions,
}

#[derive(Default)]
pub struct PointCache {
    inner: Mutex<HashMap<(i32, i32), (Instant, PointConditions)>>,
}

/// 0.1° 단위 칸 번호
pub fn cell(lat: f64, lon: f64) -> (i32, i32) {
    ((lat * 10.0).round() as i32, (lon * 10.0).round() as i32)
}

pub fn in_range(lat: f64, lon: f64) -> bool {
    lat.is_finite()
        && lon.is_finite()
        && (LAT_RANGE.0..=LAT_RANGE.1).contains(&lat)
        && (LON_RANGE.0..=LON_RANGE.1).contains(&lon)
}

impl PointCache {
    pub async fn get(
        &self,
        http: &reqwest::Client,
        lat: f64,
        lon: f64,
    ) -> anyhow::Result<PointConditions> {
        let key = cell(lat, lon);
        {
            let map = self.inner.lock().await;
            if let Some((at, v)) = map.get(&key) {
                if at.elapsed() < TTL {
                    return Ok(v.clone());
                }
            }
        }
        let (clat, clon) = (key.0 as f64 / 10.0, key.1 as f64 / 10.0);
        let c = conditions::fetch(http, clat, clon, None).await?;
        let v = PointConditions { lat: clat, lon: clon, conditions: c };
        let mut map = self.inner.lock().await;
        if map.len() >= MAX_ENTRIES {
            map.retain(|_, (at, _)| at.elapsed() < TTL);
            if map.len() >= MAX_ENTRIES {
                map.clear();
            }
        }
        map.insert(key, (Instant::now(), v.clone()));
        Ok(v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rounds_to_tenth_degree_cells() {
        assert_eq!(cell(35.94, 126.26), (359, 1263));
        assert_eq!(cell(35.96, 126.24), (360, 1262));
        assert_eq!(cell(35.91, 126.31), cell(35.94, 126.34));
    }

    #[test]
    fn accepts_only_korean_waters_range() {
        assert!(in_range(35.9, 126.3));
        assert!(!in_range(10.0, 126.3));
        assert!(!in_range(35.9, 150.0));
        assert!(!in_range(f64::NAN, 126.0));
    }
}
