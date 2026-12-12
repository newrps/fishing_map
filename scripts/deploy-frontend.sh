#!/usr/bin/env bash
# 화면 배포: 맥에서 빌드 → NAS frontend/site/releases/<버전>/에 올림 → current 바로가기 전환.
# nginx 컨테이너는 다시 만들지 않는다 (폴더를 그대로 읽음). 최근 KEEP개 버전만 남긴다.
#
#   scripts/deploy-frontend.sh             # 지금 커밋을 빌드해 배포
#   scripts/deploy-frontend.sh --rollback  # 직전 버전으로 되돌리기
#   FORCE=1 scripts/deploy-frontend.sh     # 커밋 안 된 변경이 있어도 배포
#
# V-WORLD 키(VITE_VWORLD_KEY)는 NAS의 .env에서 읽어 빌드에만 쓴다 (화면에 출력하지 않음).
set -euo pipefail

NAS="${NAS_HOST:-nas}"
REMOTE="${NAS_DIR:-/volume1/docker/fishing_map}"
SITE="$REMOTE/frontend/site"
URL="${SITE_URL:-https://fishing.zam.kr/}"
KEEP=3

root="$(cd "$(dirname "$0")/.." && pwd)"

if [[ "${1:-}" == "--rollback" ]]; then
  ssh "$NAS" "set -e; cd '$SITE'
    cur=\$(readlink current)
    prev=\$(ls -1d releases/* | sort | grep -B1 -x \"\$cur\" | head -n 1)
    if [ -z \"\$prev\" ] || [ \"\$prev\" = \"\$cur\" ]; then echo 'no previous release'; exit 1; fi
    ln -sfn \"\$prev\" current.tmp && mv -Tf current.tmp current
    echo \"rolled back: \$cur -> \$prev\""
  exit 0
fi

cd "$root"
if [[ -n "$(git status --porcelain)" && "${FORCE:-}" != "1" ]]; then
  echo "커밋 안 된 변경이 있습니다. 커밋하거나 FORCE=1로 실행하세요." >&2
  git status --short >&2
  exit 1
fi

start=$(date +%s)
cd frontend
# 패키지가 바뀌었을 때만 다시 설치
if [[ ! -f node_modules/.package-lock.json || package-lock.json -nt node_modules/.package-lock.json ]]; then
  npm ci --no-audit --no-fund
fi

key="$(ssh "$NAS" "grep '^VITE_VWORLD_KEY=' '$REMOTE/.env' | cut -d= -f2- | tr -d '\r\" '")"
if [[ -z "$key" ]]; then
  echo "NAS .env에 VITE_VWORLD_KEY가 없습니다." >&2
  exit 1
fi
VITE_VWORLD_KEY="$key" npm run build >/dev/null
unset key
test -f build/index.html

rel="$(date +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD)"
tar -C build -czf - . | ssh "$NAS" "set -e; cd '$SITE' 2>/dev/null || { mkdir -p '$SITE'; cd '$SITE'; }
  mkdir -p releases/$rel
  tar -xzf - -C releases/$rel
  test -f releases/$rel/index.html
  ln -sfn releases/$rel current.tmp && mv -Tf current.tmp current
  ls -1d releases/* | sort | head -n -$KEEP | xargs -r rm -rf
  echo \"switched to releases/$rel\""

# 실제 사이트가 새 빌드를 내보내는지 확인 (index.html의 시작 스크립트 이름 비교)
want="$(grep -o '_app/immutable/entry/start\.[^"]*\.js' build/index.html | head -n 1)"
got="$(curl -fsS -m 20 -H 'Cache-Control: no-cache' "$URL" | grep -o '_app/immutable/entry/start\.[^"]*\.js' | head -n 1 || true)"
if [[ -n "$want" && "$want" == "$got" ]]; then
  echo "OK: $URL 가 새 화면을 내보냅니다 ($(( $(date +%s) - start ))초)"
else
  echo "확인 실패: 기대 $want, 실제 ${got:-없음}" >&2
  exit 1
fi
