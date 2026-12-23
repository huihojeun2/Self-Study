# 언어 학습 허브 — 4개 언어 학습 PWA 번들

정적 웹 호스팅(GitHub Pages, Netlify, Cloudflare Pages 등)에 이 폴더를 그대로 올리면 됩니다.

## 구성
- `/` — 통합 런처 (4개 앱 바로가기 + 오프라인/설치 상태 안내)
- `/jp/` — 일본어 JLPT N2 첫걸음
- `/zh/` — 중국어 HSK 체계적 입문
- `/es/` — 스페인어 DELE A1–C1
- `/tr/` — 튀르키예 여행 회화
- `manifest.webmanifest`, `sw.js`, `icons/` — 루트 PWA 구성 (각 앱 폴더에도 자체 `manifest.webmanifest` + `icons/`가 있음)

## GitHub Pages 배포
1. 이 폴더의 내용을 저장소 루트(또는 `docs/`)에 커밋합니다.
2. 저장소 Settings → Pages에서 해당 브랜치/폴더를 선택합니다.
3. 올라간 HTTPS 주소를 Android Chrome에서 엽니다.
4. 오른쪽 위 ⋮ → **앱 설치**(또는 **홈 화면에 추가**). 앱을 열면 서비스 워커가 HTML·오디오·PDF를 캐시해 오프라인에서도 동작합니다.

첫 로드 후 캐시 용량: 약 12.9MB (HTML·오디오·PDF 포함).
