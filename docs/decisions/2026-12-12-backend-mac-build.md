# 백엔드도 맥에서 빌드해 실행 파일만 배포

## 배경
- 화면은 이미 맥 빌드(5초 배포)로 바꿨지만, 백엔드는 NAS에서 Docker 이미지를 빌드해 5~7분 걸렸다 (최근 기록: 5분 13초, 7분 12초).
- 맥(M1 Pro)은 arm64, NAS(Ryzen V1500B)는 x86_64라 그냥 빌드한 파일은 NAS에서 돌지 않는다.

## 결정
- 맥에서 `cargo zigbuild --release --target x86_64-unknown-linux-musl`로 정적 실행 파일(약 5.6MB)을 만든다. reqwest가 rustls라 OpenSSL이 필요 없다.
- NAS 백엔드 컨테이너는 `alpine:3` + `backend/bin` 읽기 전용 연결. `scripts/deploy-backend.sh`가 `releases/<버전>/server`에 올리고 `current`를 바꾼다.
- 이 NAS는 컨테이너 재시작에 54~67초가 걸려(측정), 컨테이너 안에서 서버를 반복 실행하고 배포 때는 서버 프로세스만 끝낸다(`docker exec … pkill -x server`).
- 백엔드 Dockerfile은 지웠다.

## 결과 (측정)
- 맥 빌드: 처음부터 전부 45초, 코드만 바뀐 보통 경우 11초.
- 배포 전체: 5~7분 → 13초. 되돌리기 3초.
- 컨테이너 재시작 방식이었을 때는 99초였다(대부분 NAS Docker 재시작 대기).
