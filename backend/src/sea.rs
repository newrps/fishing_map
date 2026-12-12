//! 바다 칸 격자의 수온·파고 (어종별 "좋은 곳/보통인 곳" 영역 표시용).
//!
//! 우리 바다를 0.5°(약 50km) 칸 240개로 나눠 Open-Meteo 바다 예보를 한 번에 받고 3시간 저장한다
//! (수온·파도는 천천히 변하고, Open-Meteo는 지점 수만큼 호출로 세므로 하루 최대 약 1,900회).
//! 바다 모델은 내륙 칸에도 가까운 바다 값을 채워 주므로, 고도가 0보다 높은 칸은 육지로 보고
//! 값을 비운다. 고도는 바뀌지 않으니 처음 한 번만 받아 계속 쓴다.

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;

pub const LAT0: f64 = 32.0;
pub const LON0: f64 = 124.0;
pub const STEP: f64 = 0.5;
pub const NLAT: usize = 15; // 32.0 ~ 39.0
pub const NLON: usize = 16; // 124.0 ~ 131.5
const TTL: Duration = Duration::from_secs(3 * 60 * 60);
/// Open-Meteo 고도 API는 한 번에 100곳까지
const ELEVATION_BATCH: usize = 100;

#[derive(Serialize, Clone)]
pub struct SeaGrid {
    /// 남서쪽 칸 중심과 간격(도). 값은 위도 행(남→북), 각 행은 경도(서→동) 순서. 육지 칸은 null
    pub lat0: f64,
    pub lon0: f64,
    pub step: f64,
    pub nlat: usize,
    pub nlon: usize,
    /// 수온 (°C)
    pub sst: Vec<Option<f32>>,
    /// 파고 (m)
    pub wave: Vec<Option<f32>>,
    /// 기준 시각 (Asia/Seoul, ISO)
    pub time: String,
    /// 오늘부터 7일: 날짜별 낮(05~19시) 평균 수온·최대 파고 (날짜 고르기용)
    pub days: Vec<SeaDay>,
}

#[derive(Serialize, Clone)]
pub struct SeaDay {
    /// YYYY-MM-DD
    pub date: String,
    pub sst: Vec<Option<f32>>,
    pub wave: Vec<Option<f32>>,
}

#[derive(Default)]
pub struct SeaCache {
    grid: Mutex<Option<(Instant, SeaGrid)>>,
    /// 칸별 육지 여부 (한 번 받으면 계속 사용)
    land: Mutex<Option<Vec<bool>>>,
}

#[derive(Deserialize)]
struct MarineCurrent {
    time: String,
    sea_surface_temperature: Option<f64>,
    wave_height: Option<f64>,
}
#[derive(Deserialize, Default)]
struct MarineHourly {
    #[serde(default)]
    time: Vec<String>,
    #[serde(default)]
    sea_surface_temperature: Vec<Option<f64>>,
    #[serde(default)]
    wave_height: Vec<Option<f64>>,
}
#[derive(Deserialize)]
struct MarinePoint {
    current: MarineCurrent,
    #[serde(default)]
    hourly: MarineHourly,
}
#[derive(Deserialize)]
struct Elevation {
    elevation: Vec<f64>,
}

fn coords() -> (Vec<String>, Vec<String>) {
    let mut lats = Vec::with_capacity(NLAT * NLON);
    let mut lons = Vec::with_capacity(NLAT * NLON);
    for i in 0..NLAT {
        for j in 0..NLON {
            lats.push(format!("{:.2}", LAT0 + STEP * i as f64));
            lons.push(format!("{:.2}", LON0 + STEP * j as f64));
        }
    }
    (lats, lons)
}

impl SeaCache {
    pub async fn get(&self, http: &reqwest::Client) -> anyhow::Result<SeaGrid> {
        let mut guard = self.grid.lock().await;
        if let Some((at, g)) = guard.as_ref() {
            if at.elapsed() < TTL {
                return Ok(g.clone());
            }
        }
        let land = self.land(http).await;
        let grid = fetch(http, land.as_deref()).await?;
        *guard = Some((Instant::now(), grid.clone()));
        Ok(grid)
    }

    /// 육지 칸 표시. 받지 못하면 None (그때는 거르지 않고, 다음 요청 때 다시 시도)
    async fn land(&self, http: &reqwest::Client) -> Option<Vec<bool>> {
        let mut guard = self.land.lock().await;
        if guard.is_none() {
            match fetch_land(http).await {
                Ok(v) => *guard = Some(v),
                Err(e) => tracing::warn!("elevation failed: {e}"),
            }
        }
        guard.clone()
    }
}

async fn fetch_land(http: &reqwest::Client) -> anyhow::Result<Vec<bool>> {
    let (lats, lons) = coords();
    let mut land = Vec::with_capacity(lats.len());
    for (la, lo) in lats
        .chunks(ELEVATION_BATCH)
        .zip(lons.chunks(ELEVATION_BATCH))
    {
        let url = format!(
            "https://api.open-meteo.com/v1/elevation?latitude={}&longitude={}",
            la.join(","),
            lo.join(",")
        );
        let e: Elevation = http
            .get(&url)
            .send()
            .await?
            .error_for_status()?
            .json()
            .await?;
        anyhow::ensure!(e.elevation.len() == la.len(), "elevation count mismatch");
        land.extend(e.elevation.iter().map(|&h| h > 0.0));
    }
    Ok(land)
}

async fn fetch(http: &reqwest::Client, land: Option<&[bool]>) -> anyhow::Result<SeaGrid> {
    let (lats, lons) = coords();
    let url = format!(
        "https://marine-api.open-meteo.com/v1/marine?latitude={}&longitude={}\
         &current=sea_surface_temperature,wave_height\
         &hourly=sea_surface_temperature,wave_height&forecast_days=7&timezone=Asia%2FSeoul",
        lats.join(","),
        lons.join(",")
    );
    let points: Vec<MarinePoint> = http
        .get(&url)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    anyhow::ensure!(
        points.len() == NLAT * NLON,
        "expected {} points, got {}",
        NLAT * NLON,
        points.len()
    );
    let is_land = |k: usize| land.is_some_and(|l| l.get(k).copied().unwrap_or(false));
    let sst = points
        .iter()
        .enumerate()
        .map(|(k, p)| {
            if is_land(k) {
                None
            } else {
                p.current.sea_surface_temperature.map(|v| v as f32)
            }
        })
        .collect();
    let wave = points
        .iter()
        .enumerate()
        .map(|(k, p)| {
            if is_land(k) {
                None
            } else {
                p.current.wave_height.map(|v| v as f32)
            }
        })
        .collect();
    let day_list = crate::daily::dates(&points[0].hourly.time);
    let days = day_list
        .iter()
        .map(|d| SeaDay {
            date: d.clone(),
            sst: points
                .iter()
                .enumerate()
                .map(|(k, p)| {
                    if is_land(k) {
                        None
                    } else {
                        crate::daily::day_mean(&p.hourly.time, &p.hourly.sea_surface_temperature, d)
                            .map(|v| v as f32)
                    }
                })
                .collect(),
            wave: points
                .iter()
                .enumerate()
                .map(|(k, p)| {
                    if is_land(k) {
                        None
                    } else {
                        crate::daily::day_max(&p.hourly.time, &p.hourly.wave_height, d)
                            .map(|v| v as f32)
                    }
                })
                .collect(),
        })
        .collect();
    Ok(SeaGrid {
        lat0: LAT0,
        lon0: LON0,
        step: STEP,
        nlat: NLAT,
        nlon: NLON,
        sst,
        wave,
        time: points[0].current.time.clone(),
        days,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grid_covers_korean_seas_row_major() {
        let (lats, lons) = coords();
        assert_eq!(lats.len(), NLAT * NLON);
        assert_eq!((lats[0].as_str(), lons[0].as_str()), ("32.00", "124.00"));
        // 둘째 행 첫 칸 = 32.5°N, 124.0°E
        assert_eq!(
            (lats[NLON].as_str(), lons[NLON].as_str()),
            ("32.50", "124.00")
        );
        assert_eq!(lats.last().map(String::as_str), Some("39.00"));
        assert_eq!(lons.last().map(String::as_str), Some("131.50"));
    }
}
