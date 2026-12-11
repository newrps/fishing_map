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
- `GET /api/sea-grid` — 바다 칸 격자의 수온·파고 (0.5°, 240칸, 북위 32~39°·동경 124~131.5°). Open-Meteo 바다 예보를 한 번에 받아 3시간 캐시(하루 최대 약 1,900회). 바다 모델이 내륙에도 값을 채우므로 고도가 0보다 높은 칸은 null(고도는 서버 시작 후 처음 한 번만 받음) → 어종별 영역 색과 관측소별 출조 지수에 사용

### 2. 프론트엔드

```bash
cd frontend
npm install
npm run dev
# → http://localhost:5173
```

Vite proxy가 `/api/*` → `http://127.0.0.1:8765`로 자동 전달.

## 출조 지수 (어종별 참고값)

관측소·지점 팝업과 한 달 달력에 **좋음 / 보통 / 별로 / 출조 주의**를 보여 준다. 기준표와 계산은 `frontend/src/lib/fishing.ts` 한 곳에 있다.

- 어종 14종(감성돔, 참돔, 벵에돔, 우럭, 볼락, 농어, 광어, 갑오징어, 주꾸미, 무늬오징어, 갈치, 고등어, 쥐노래미, 방어) + "전체"(공통 기준). 지도 위 버튼 줄에서 **한 번에 하나만** 고르고, 버튼은 이번 달 제철 어종이 먼저 온다. 고른 어종은 브라우저에 기억(`localStorage` `fishing-map:species`)되고 팝업·달력·입질 시간대가 모두 따른다.
- 어종을 고르면 지도에 **오늘 출조 지수 영역**(초록 좋음, 노랑 보통, 빨강 주의, 칠하지 않음 = 별로)을 깔고, 관측소 점도 같은 색으로 바꾸며(주 해역이 아니면 흐리게), "오늘 ○○ 좋은 곳" 관측소를 최대 5곳 보여 준다. 계산은 `frontend/src/lib/seamap.ts`: 바다 칸 수온·파고(`/api/sea-grid`) + 바람 격자 보간(`/api/wind-grid`) + 그날 물때·시즌. 관측소는 가장 가까운 바다 칸 값을 쓴다.
- 영역 그림(`FishAreaLayer.svelte`)은 0.05°(약 5km) 픽셀로 그리고, 육지 픽셀은 `frontend/src/lib/landmask.ts`(Natural Earth 1:10m land, 퍼블릭 도메인)로 비워 바다에만 칠한다. 육지 지도는 `scripts/landmask.py`로 다시 만들 수 있다.
- 안전 우선: 바람 10m/s 이상 또는 파고 2m 이상이면 어종과 상관없이 "출조 주의".
- 점수: 시즌(제철 +2, 비시즌 −2), 수온(적정 +2, 크게 벗어나면 −2), 물때(어종이 좋아하는 조류 세기 ±1), 바람(4m/s 미만 +1, 8m/s 이상 −1), 파도·물 상태(어종별 ±1), 주 해역 아님 −1. 어종은 6점 이상이면 좋음이라, 날씨를 모르는 먼 날짜는 좋음이 되지 않는다.
- 입질 시간대(물때 곡선의 초록 띠): 물이 움직이는 시간(만조·간조 전후 45분 제외, 들물을 좋아하는 어종은 들물만)과 어종이 좋아하는 시간대(해 뜰·질 무렵, 아침, 낮, 밤)가 겹치는 구간. 일출·일몰은 `frontend/src/lib/sun.ts`에서 천문 근사식으로 계산(외부 API 없음).
- 기준값은 낚시인 경험에서 흔히 쓰는 대략적인 범위이며 검증된 예측이 아니다. 화면에도 참고값이라고 적는다. 값을 바꿀 때는 `SPECIES` 표만 고치면 된다.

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
