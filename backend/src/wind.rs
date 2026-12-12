//! 바다 전체 바람 격자 (지도 위 바람 흐름 애니메이션용).
//!
//! 우리 바다와 주변을 덮는 0.75° 격자(168개 지점)의 현재 바람을 Open-Meteo에서 한 번에 받아
//! u/v(동·북 방향 성분, m/s)로 바꿔 돌려준다. Open-Meteo는 지점 수만큼 호출로 세므로
//! (무료 하루 1만 회, 1시간 캐시면 하루 최대 약 4,000회), 누군가 요청할 때만 받고 1시간 동안 메모리에 둔다.

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

pub const LAT0: f64 = 31.5;
pub const LON0: f64 = 122.25;
pub const STEP: f64 = 0.75;
pub const NLAT: usize = 12; // 31.5 ~ 39.75
pub const NLON: usize = 14; // 122.25 ~ 132.0
const TTL: Duration = Duration::from_secs(60 * 60);

#[derive(Serialize, Clone)]
pub struct WindGrid {
    /// 남서쪽 모서리와 간격(도). 값은 위도 행(남→북) 순서, 각 행은 경도(서→동) 순서.
    pub lat0: f64,
    pub lon0: f64,
    pub step: f64,
    pub nlat: usize,
    pub nlon: usize,
    /// 동쪽 성분 (m/s)
    pub u: Vec<f32>,
    /// 북쪽 성분 (m/s)
    pub v: Vec<f32>,
    /// 풍속 (m/s)
    pub speed: Vec<f32>,
    /// 관측 기준 시각 (Asia/Seoul, ISO)
    pub time: String,
    /// 오늘부터 7일: 날짜별 낮(05~19시) 최대 풍속 m/s (날짜 고르기용)
    pub days: Vec<WindDay>,
}

#[derive(Serialize, Clone)]
pub struct WindDay {
    /// YYYY-MM-DD
    pub date: String,
    pub speed: Vec<f32>,
}

#[derive(Default)]
pub struct WindCache {
    inner: Mutex<Option<(Instant, WindGrid)>>,
}

#[derive(Deserialize)]
struct Current {
    time: String,
    wind_speed_10m: Option<f64>,
    wind_direction_10m: Option<f64>,
}

#[derive(Deserialize, Default)]
struct Hourly {
    #[serde(default)]
    time: Vec<String>,
    #[serde(default)]
    wind_speed_10m: Vec<Option<f64>>,
}

#[derive(Deserialize)]
struct Point {
    current: Current,
    #[serde(default)]
    hourly: Hourly,
}

/// 기상 풍향(바람이 불어오는 방향, 0=북)과 풍속 → 바람이 향하는 u(동), v(북) 성분
pub fn to_uv(speed: f64, from_deg: f64) -> (f64, f64) {
    let r = from_deg.to_radians();
    (-speed * r.sin(), -speed * r.cos())
}

impl WindCache {
    pub async fn get(&self, http: &reqwest::Client) -> anyhow::Result<WindGrid> {
        let mut guard = self.inner.lock().await;
        if let Some((at, grid)) = guard.as_ref() {
            if at.elapsed() < TTL {
                return Ok(grid.clone());
            }
        }
        let grid = fetch(http).await?;
        *guard = Some((Instant::now(), grid.clone()));
        Ok(grid)
    }
}

async fn fetch(http: &reqwest::Client) -> anyhow::Result<WindGrid> {
    let mut lats = Vec::with_capacity(NLAT * NLON);
    let mut lons = Vec::with_capacity(NLAT * NLON);
    for i in 0..NLAT {
        for j in 0..NLON {
            lats.push(format!("{:.2}", LAT0 + STEP * i as f64));
            lons.push(format!("{:.2}", LON0 + STEP * j as f64));
        }
    }
    let url = format!(
        "https://api.open-meteo.com/v1/forecast?latitude={}&longitude={}\
         &current=wind_speed_10m,wind_direction_10m&hourly=wind_speed_10m&forecast_days=7\
         &wind_speed_unit=ms&timezone=Asia%2FSeoul",
        lats.join(","),
        lons.join(",")
    );
    let points: Vec<Point> = http.get(&url).send().await?.error_for_status()?.json().await?;
    anyhow::ensure!(
        points.len() == NLAT * NLON,
        "expected {} points, got {}",
        NLAT * NLON,
        points.len()
    );
    let mut u = Vec::with_capacity(points.len());
    let mut v = Vec::with_capacity(points.len());
    let mut speed = Vec::with_capacity(points.len());
    for p in &points {
        let s = p.current.wind_speed_10m.unwrap_or(0.0);
        let d = p.current.wind_direction_10m.unwrap_or(0.0);
        let (uu, vv) = to_uv(s, d);
        u.push(uu as f32);
        v.push(vv as f32);
        speed.push(s as f32);
    }
    let days = crate::daily::dates(&points[0].hourly.time)
        .into_iter()
        .map(|d| WindDay {
            speed: points
                .iter()
                .map(|p| crate::daily::day_max(&p.hourly.time, &p.hourly.wind_speed_10m, &d).unwrap_or(0.0) as f32)
                .collect(),
            date: d,
        })
        .collect();
    Ok(WindGrid {
        lat0: LAT0,
        lon0: LON0,
        step: STEP,
        nlat: NLAT,
        nlon: NLON,
        u,
        v,
        speed,
        time: points[0].current.time.clone(),
        days,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn north_wind_blows_south() {
        // 북풍(0°)은 남쪽으로 분다: u≈0, v<0
        let (u, v) = to_uv(10.0, 0.0);
        assert!(u.abs() < 1e-9 && (v + 10.0).abs() < 1e-9);
        // 서풍(270°)은 동쪽으로 분다: u>0
        let (u, v) = to_uv(5.0, 270.0);
        assert!((u - 5.0).abs() < 1e-9 && v.abs() < 1e-9);
    }
}
