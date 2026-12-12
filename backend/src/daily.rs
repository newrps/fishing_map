//! 시간별 예보를 날짜별 "낮(05~19시)" 요약으로 묶는다.
//! 출조 판단은 안전 쪽으로 보수적으로: 바람·파고는 낮 동안 최댓값, 수온은 낮 평균.

/// 낮으로 보는 시간 (양 끝 포함)
const DAY_HOURS: std::ops::RangeInclusive<u32> = 5..=19;

fn hour_of(t: &str) -> Option<u32> {
    // "2026-12-12T05:00"
    t.get(11..13)?.parse().ok()
}

fn day_values<'a>(
    times: &'a [String],
    vals: &'a [Option<f64>],
    date: &'a str,
) -> impl Iterator<Item = f64> + 'a {
    times.iter().zip(vals).filter_map(move |(t, v)| {
        let h = hour_of(t)?;
        (t.starts_with(date) && DAY_HOURS.contains(&h))
            .then_some(*v)
            .flatten()
    })
}

/// 그날(YYYY-MM-DD) 낮 최댓값
pub fn day_max(times: &[String], vals: &[Option<f64>], date: &str) -> Option<f64> {
    day_values(times, vals, date).reduce(f64::max)
}

/// 그날(YYYY-MM-DD) 낮 평균
pub fn day_mean(times: &[String], vals: &[Option<f64>], date: &str) -> Option<f64> {
    let (sum, n) = day_values(times, vals, date).fold((0.0, 0u32), |(s, n), v| (s + v, n + 1));
    (n > 0).then(|| sum / f64::from(n))
}

/// 시간 목록에 나오는 날짜들(YYYY-MM-DD), 순서대로 중복 없이
pub fn dates(times: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for t in times {
        if let Some(d) = t.get(0..10) {
            if out.last().map(String::as_str) != Some(d) {
                out.push(d.to_string());
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn summarises_daytime_only() {
        let times: Vec<String> = [
            "2026-12-12T03:00",
            "2026-12-12T06:00",
            "2026-12-12T12:00",
            "2026-12-12T21:00",
            "2026-12-13T06:00",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        let vals = vec![Some(9.0), Some(2.0), Some(4.0), Some(8.0), Some(1.0)];
        // 03시·21시는 밤이라 빠진다
        assert_eq!(day_max(&times, &vals, "2026-12-12"), Some(4.0));
        assert_eq!(day_mean(&times, &vals, "2026-12-12"), Some(3.0));
        assert_eq!(day_max(&times, &vals, "2026-12-14"), None);
        assert_eq!(
            dates(&times),
            vec!["2026-12-12".to_string(), "2026-12-13".to_string()]
        );
    }
}
