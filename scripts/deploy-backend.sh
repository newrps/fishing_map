#!/usr/bin/env bash
# 백엔드 배포: 맥에서 NAS용(x86_64 리눅스, musl 정적) 실행 파일을 빌드 → NAS backend/bin/releases/<버전>/server에
# 올림 → current 바로가기 전환 → 백엔드 컨테이너 재시작 → 건강 확인. 최근 KEEP개 버전만 남긴다.
#
#   scripts/deploy-backend.sh             # 지금 커밋을 빌드해 배포
#   scripts/deploy-backend.sh --rollback  # 직전 버전으로 되돌리기
#   FORCE=1 scripts/deploy-backend.sh     # 커밋 안 된 변경이 있어도 배포
#
# 필요: zig(brew), cargo-zigbuild(cargo install), rustup target x86_64-unknown-linux-musl
set -euo pipefail

NAS="${NAS_HOST:-nas}"
REMOTE="${NAS_DIR:-/volume1/docker/fishing_map}"
BIN="$REMOTE/backend/bin"
DOCKER=/usr/local/bin/docker
URL="${SITE_URL:-https://fishing.zam.kr}/api/health"
TARGET=x86_64-unknown-linux-musl
KEEP=3

root="$(cd "$(dirname "$0")/.." && pwd)"

restart_and_check() {
  # 컨테이너는 그대로 두고 서버 프로세스만 끝낸다 (컨테이너 안 반복 실행기가 새 파일로 다시 띄움)
  ssh "$NAS" "$DOCKER exec fishing-map-backend pkill -x server"
  sleep 1
  for _ in $(seq 1 30); do
    if curl -fsS -m 5 "$URL" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "건강 확인 실패: $URL" >&2
  return 1
}

if [[ "${1:-}" == "--rollback" ]]; then
  ssh "$NAS" "set -e; cd '$BIN'
    cur=\$(readlink current)
    prev=\$(ls -1d releases/* | sort | grep -B1 -x \"\$cur\" | head -n 1)
    if [ -z \"\$prev\" ] || [ \"\$prev\" = \"\$cur\" ]; then echo 'no previous release'; exit 1; fi
    ln -sfn \"\$prev\" current.tmp && mv -Tf current.tmp current
    echo \"rolled back: \$cur -> \$prev\""
  restart_and_check
  echo "OK: 되돌린 버전이 응답합니다"
  exit 0
fi

cd "$root"
if [[ -n "$(git status --porcelain)" && "${FORCE:-}" != "1" ]]; then
  echo "커밋 안 된 변경이 있습니다. 커밋하거나 FORCE=1로 실행하세요." >&2
  git status --short >&2
  exit 1
fi

start=$(date +%s)
(cd backend && cargo zigbuild -q --release --target "$TARGET")
bin="backend/target/$TARGET/release/fishing-map-backend"
test -x "$bin"
built=$(date +%s)

rel="$(date +%Y%m%d-%H%M%S)-$(git rev-parse --short HEAD)"
# NAS는 scp가 꺼져 있어 ssh로 보낸다
ssh "$NAS" "set -e; mkdir -p '$BIN/releases/$rel' && cat > '$BIN/releases/$rel/server' && chmod 755 '$BIN/releases/$rel/server'" < "$bin"
ssh "$NAS" "set -e; cd '$BIN'
  ln -sfn releases/$rel current.tmp && mv -Tf current.tmp current
  ls -1d releases/* | sort | head -n -$KEEP | xargs -r rm -rf
  echo \"switched to releases/$rel\""
restart_and_check
echo "OK: 백엔드 배포 완료 (빌드 $((built - start))초 · 전체 $(( $(date +%s) - start ))초)"
