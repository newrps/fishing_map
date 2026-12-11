# 🎣 물때 지도 (fishing-map)

전국 조위관측소 만조·간조 정보 + Leaflet 지도. KHOA OpenAPI 사용.

## 구성

```
backend/   Rust (axum) — KHOA API 프록시 + CORS
frontend/  SvelteKit + Leaflet + OpenSeaMap
```

## 실행

### 1. 백엔드

```bash
cd backend
# .env 파일에 KHOA_SERVICE_KEY 채우기
cargo run
# → http://127.0.0.1:8765
```

엔드포인트
- `GET /api/health`
- `GET /api/stations` — 전국 50여 개 조위관측소 목록
- `GET /api/tide/:code` — 오늘 만조·간조 (예: `/api/tide/DT_0001`)
- `GET /api/tide/:code/:date` — 특정 날짜 (date=YYYYMMDD)
- `GET /api/conditions/:code[/:date]` — 날씨·수온·파고 (Open-Meteo)
- `GET /api/conditions-at?lat=&lon=` — 지도 아무 곳의 지금 날씨·바람·수온·파고 (0.1° 칸 단위로 반올림, 30분 캐시, 우리나라 주변 범위만)와 지점 이름(`place`: 육지는 V-WORLD 주소의 시·군 "군산", 바다는 가장 가까운 관측소의 시·군 + "앞바다"(30km 이내)/"먼바다", 0.01° 칸 하루 캐시), 육지 여부(`on_land`). 백엔드에 `VWORLD_KEY` 필요(없으면 이름 없이 동작). 물때는 관측소에만 있어 가장 가까운 관측소로 안내
- `GET /api/wind-grid` — 바다 전체 바람 격자 (0.75°, 168지점, u/v·풍속 m/s). Open-Meteo에서 한 번에 받아 1시간 캐시 → 지도 [바람] 버튼의 흐름 애니메이션에 사용

### 2. 프론트엔드

```bash
cd frontend
npm install
npm run dev
# → http://localhost:5173
```

Vite proxy가 `/api/*` → `http://127.0.0.1:8765`로 자동 전달.

## KHOA 키 발급

1. https://data.go.kr 접속 후 카카오/네이버로 로그인
2. "국립해양조사원 조석예보" 검색
3. 활용신청 → 즉시 자동승인
4. 마이페이지 → 오픈API → 인증키 (Encoding 버전) 복사
5. `backend/.env`의 `KHOA_SERVICE_KEY=`에 붙여넣기

## API 응답 형태

```json
{
  "obs_code": "DT_0001",
  "obs_name": "인천",
  "date": "20260427",
  "lat": 37.45194,
  "lon": 126.59222,
  "events": [
    { "time": "01:32", "datetime": "...", "level_cm": 639, "kind": "high" },
    { "time": "07:43", "datetime": "...", "level_cm": 225, "kind": "low" }
  ]
}
```

`kind`는 인접 조위 비교로 자동 결정 (`high` = 만조, `low` = 간조).
