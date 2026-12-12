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
- `GET /api/wind-grid` — 바다 전체 바람 격자 (0.75°, 168지점, u/v·풍속 m/s). Open-Meteo에서 한 번에 받아 1시간 캐시 → 지도 [바람] 버튼의 흐름 애니메이션에 사용. 7일치 날짜별 낮 최대 풍속(`days`)도 같은 요청으로 받아 날짜 고르기에 사용
- `GET /api/warnings` — 기상청 기상특보 현황(data.go.kr 기상특보 조회서비스 `getPwnStatus`, 10분 캐시). "o 풍랑주의보 : 구역, 구역" 줄을 `{kind, zones}`로 나눠 준다. 인증키는 KHOA와 같은 data.go.kr 키(`KHOA_SERVICE_KEY`, 이미 URL 인코딩된 값 — 다시 인코딩하면 "등록되지 않은 서비스키" 오류). 화면은 바다 구역(이름에 "바다", 서해5도, 울릉도·독도)의 풍랑·강풍·폭풍해일·태풍 특보만 쓴다
- `GET /api/observed/:code` — 관측소 실측값(국립해양조사원 "조위관측소 최신 관측데이터" `dtRecent`, 10분 간격, 관측소마다 10분 캐시): 수온·기온·풍속/순간최대/풍향·기압·조위·염분. 장비가 없는 항목은 null, 목록에 없는 코드는 400. data.go.kr 키는 KHOA와 같고, 이 API도 활용신청이 되어 있어야 한다
- `GET /api/sea-grid` — 바다 칸 격자의 수온·파고 (0.5°, 240칸, 북위 32~39°·동경 124~131.5°)와 7일치 날짜별 낮 요약(`days`). Open-Meteo 바다 예보를 한 번에 받아 3시간 캐시(하루 최대 약 1,900회). 바다 모델이 내륙에도 값을 채우므로 고도가 0보다 높은 칸은 null(고도는 서버 시작 후 처음 한 번만 받음) → 어종별 영역 색과 관측소별 출조 지수에 사용

### 2. 프론트엔드

```bash
cd frontend
npm install
npm run dev
# → http://localhost:5173
```

Vite proxy가 `/api/*` → `http://127.0.0.1:8765`로 자동 전달.

## 배포 (NAS, 맥에서만)

NAS(`ssh nas`, `/volume1/docker/fishing_map`)에서 `docker compose -p fishing_map`으로 돈다. 비밀 값은 NAS의 `.env`(`KHOA_SERVICE_KEY`, `VITE_VWORLD_KEY`, `HOST_PORT`, `RUST_LOG`)에만 있다.

**화면 (약 5초)** — NAS에서 빌드하지 않는다.

```bash
scripts/deploy-frontend.sh             # 지금 커밋을 맥에서 빌드 → NAS frontend/site/releases/<시각-커밋>/ 업로드 → current 바로가기 전환 → 사이트 확인
scripts/deploy-frontend.sh --rollback  # 직전 버전으로 되돌리기 (몇 초)
FORCE=1 scripts/deploy-frontend.sh     # 커밋 안 된 변경이 있어도 배포
```

- 화면 컨테이너는 그냥 `nginx:1.27-alpine`이고 `frontend/site`(읽기 전용)와 `frontend/nginx.conf`를 연결해 쓴다. 최근 3개 버전만 남긴다.
- `VITE_VWORLD_KEY`는 NAS `.env`에서 읽어 빌드할 때만 쓴다(맥에 따로 둘 필요 없음).
- `index.html`은 `no-cache`라 배포 직후 바로 새 화면이 보이고, `_app/immutable/`의 해시 파일은 1년 캐시.

**백엔드 (약 13초)** — NAS에서 빌드하지 않는다. 맥에서 NAS용(x86_64 리눅스, musl 정적) 실행 파일을 만든다.

```bash
scripts/deploy-backend.sh             # 맥에서 cargo zigbuild → NAS backend/bin/releases/<시각-커밋>/server 업로드 → current 전환 → 서버 프로세스만 재시작 → /api/health 확인
scripts/deploy-backend.sh --rollback  # 직전 버전으로 되돌리기 (약 3초)
```

- 맥 준비(한 번): `brew install zig`, `cargo install --locked cargo-zigbuild`, `rustup target add x86_64-unknown-linux-musl`. reqwest가 rustls를 써서 OpenSSL 없이 정적 빌드된다.
- 백엔드 컨테이너는 그냥 `alpine:3`이고 `backend/bin`(읽기 전용)을 연결해 `/srv/bin/current/server`를 컨테이너 안 반복 실행기로 돌린다. 이 NAS에서는 컨테이너 재시작이 1분 가까이 걸려서, 배포 때는 `docker exec … pkill -x server`로 서버 프로세스만 끝내면 1초 뒤 새 파일로 다시 뜬다. 최근 3개 버전만 남긴다.
- NAS는 `scp`가 꺼져 있어 파일은 `ssh nas 'cat > 파일' < 파일`로 보낸다. NAS `/tmp`는 실행이 막혀 있다.

`docker-compose.yml`이나 `frontend/nginx.conf`를 바꿨으면 `tar -cf - docker-compose.yml frontend/nginx.conf | ssh nas 'cd /volume1/docker/fishing_map && tar -xf -'`로 복사한 뒤 `docker compose -p fishing_map up -d <서비스>`로 그 컨테이너를 다시 만든다(이 NAS에서 몇 분 걸리지만 끊기는 건 몇 초).

## 출조 지수 (어종별 참고값)

관측소·지점 팝업과 한 달 달력에 **좋음 / 보통 / 별로 / 출조 주의**를 보여 준다. 기준표와 계산은 `frontend/src/lib/fishing.ts` 한 곳에 있다.

- 어종 14종(감성돔, 참돔, 벵에돔, 우럭, 볼락, 농어, 광어, 갑오징어, 주꾸미, 무늬오징어, 갈치, 고등어, 쥐노래미, 방어) + "전체"(공통 기준). 지도 위 버튼 줄에서 **한 번에 하나만** 고르고, 버튼은 이번 달 제철 어종이 먼저 온다. 고른 어종은 브라우저에 기억(`localStorage` `fishing-map:species`)되고 팝업·달력·입질 시간대가 모두 따른다.
- 어종을 고르면 지도에 **오늘 출조 지수 영역**(초록 좋음, 노랑 보통, 빨강 주의, 칠하지 않음 = 별로)을 깔고, 관측소 점도 같은 색으로 바꾸며(주 해역이 아니면 흐리게), "오늘 ○○ 좋은 곳" 관측소를 최대 5곳 보여 준다. 계산은 `frontend/src/lib/seamap.ts`: 바다 칸 수온·파고(`/api/sea-grid`) + 바람 격자 보간(`/api/wind-grid`) + 그날 물때·시즌. 관측소는 가장 가까운 바다 칸 값을 쓴다.
- **다국어 (한국어·English·日本語·中文)**: 처음엔 브라우저 언어를 따르고, 오른쪽 위(휴대폰은 오른쪽 아래) 🌐 버튼으로 바꾸면 기억(`localStorage` `fishing-map:lang`). `frontend/src/lib/i18n.ts`의 `$t('한국어 문장', {값})` — 번역 열쇠는 한국어 문장 그대로이고 사전은 `frontend/src/lib/i18n-dict.ts`(빠진 문장은 한국어로 보인다). **화면에 새 문장을 넣으면 사전에 세 언어를 함께 추가한다.** 관측소 이름은 `STATION_NAMES`(영어 로마자, 일본어·중국어는 한자가 확실한 곳만 한자), V-WORLD 지점 이름·특보 구역 이름은 `placeName`/`zoneName`(한글→로마자 + 부분 번역). 기상청 특보 안내문과 법령 원문은 한국어만 있어 "한국어 원문"으로 표시한다. 일본어·중국어는 원어민 검수 권장.
- **다크 모드**: 기기(휴대폰·PC)의 다크 모드 설정을 따른다. 색은 `frontend/src/routes/app.css`의 디자인 토큰(`--c-page`, `--c-panel`, `--c-surface`, `--c-text`, `--c-muted`, `--c-accent`, `--c-good-bg` 등)에만 정의하고, 화면 코드는 토큰을 쓴다. 어두운 화면에서는 일반 지도 타일(`.base-tiles`: V-WORLD 일반·백지도, OpenStreetMap)만 색을 뒤집어 어둡게 하고, 위성·다크 지도와 영역·바람 층은 그대로 둔다. 새 색이 필요하면 토큰부터 추가한다.
- **관측소 실측**: 오늘 관측소 팝업에 "📡 관측소 실측" 칸(수온·기온·바람·조위·염분·기압, 관측 시각). 위 날씨 칸(Open-Meteo 예보 모델값)과 구분해 보여 주고, 오늘 출조 지수의 수온은 실측값이 있으면 실측을 쓴다.
- **달**: 관측소 팝업의 물때 그래프 아래에 달 모양·이름, 밝기(그날 21시 기준 %), 월출·월몰. `frontend/src/lib/moon.ts`에서 천문 근사식으로 계산(외부 API 없음, 오차 몇 분).
- **공유 링크**: 관측소·지점 팝업의 [공유] 버튼. 휴대폰은 공유 창, PC는 링크 복사(안 되면 주소 칸 표시). 주소 형식 `/?st=DT_0037&d=20261213&f=gamseongdom`(관측소·날짜·어종) 또는 `/?lat=35.9&lon=126.3&f=…`(지도 지점). 들어올 때 `frontend/src/lib/share.ts`의 `readShare`가 값을 검사해(목록에 있는 관측소, 실제 날짜, 우리 바다 범위 좌표, 있는 어종만) 쓰고 나머지는 무시한다.
- **날짜 고르기**: 어종을 고르면 "좋은 곳" 줄 앞에 `[오늘] [내일] [토 ○일] [일 ○일]`(7일 안에 드는 주말만). 고른 날 기준으로 지도 색·관측소 점·좋은 곳이 바뀌고, 관측소 팝업도 그 날짜로 열린다. 오늘은 지금 값, 그 뒤 날짜는 **낮(05~19시) 최대 바람·파고와 낮 평균 수온**으로 판단(`backend/src/daily.rs`). 같은 기준으로 `/api/conditions/:code/:date`(예보·과거일)에도 `wind_speed_max`·`wave_height_max`를 붙여 팝업·달력의 출조 지수도 낮 최댓값을 쓴다(화면의 날씨 칸은 그대로 12시 값). 기상특보는 지금 발효 중인 것만 알 수 있어 오늘에만 적용. 지도 색·좋은 곳은 약 50km 칸 대략값이라 관측소 팝업(그 지점 예보)과 다를 수 있다.
- **금어기·금지체장**: `frontend/src/lib/fishing.ts`의 `RULES`. 출처는 법제처 원문 수산자원관리법 시행령 [별표 1](포획·채취 금지 기간·구역, 2026. 6. 23. 개정)·[별표 2](금지 체장, 2024. 6. 4. 개정), 시행 2026. 7. 1. 금어기에는 출조 지수가 "금어기"(주의 색)이고, 어종 버튼에 🚫, "좋은 곳" 대신 금어기 안내, 달력에서 해당 날짜는 주의 색. 고등어처럼 기간이 장관 고시로 정해지는 경우는 날짜로 막지 않고 안내만 한다. **시행령이 개정되면 이 표를 다시 맞춰야 한다** (법제처 OpenAPI `lawService.do?target=law&MST=<법령일련번호>`의 `별표` 항목에서 원문 확인). 시즌 표(`SPECIES`)도 금어기와 겹치지 않게 맞췄다(쥐노래미 제철 1~3월, 감성돔 5월·갈치 7월 제외).
- **기상특보**: 발효 중인 바다 특보가 있으면 위쪽에 "⚠ 풍랑주의보 4곳" 표시(누르면 구역·안내문), 해당 관측소는 빨간 테두리, 바다 영역은 빨강, 팝업은 빨간 안내와 함께 출조 지수 "출조 주의". 특보구역 경계 자료가 없어 `frontend/src/lib/warnings.ts`에서 구역 이름을 넓은 해역(서해중부·서해남부·남해서부·남해동부·동해중부·동해남부·제주도·울릉도독도)과 앞바다/먼바다로만 대응한다. 관측소는 경계에 걸치면 양쪽 해역, 섬 관측소는 먼바다 특보까지 적용(넓게 경고). 바다 칸·지도 지점은 가장 가까운 관측소의 주 해역 + 해안에서의 거리(약 25km 안 앞바다, 약 10km 밖 먼바다)로 판단. 특보는 오늘에만 적용한다.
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
