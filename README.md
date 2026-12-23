# 언어 학습 허브 — 5개 언어 학습 PWA 번들

정적 웹 호스팅(GitHub Pages, Netlify, Cloudflare Pages 등)에 이 폴더를 그대로 올리면 됩니다.

## 구성
- `/` — 통합 런처 (5개 앱 · 특별 연습실 바로가기 + 오늘의 대시보드 + 오프라인/설치 상태 안내)
- `/jp/` — 일본어 JLPT N2 첫걸음
- `/zh/` — 중국어 HSK 체계적 입문
- `/es/` — 스페인어 DELE A1–C1
- `/tr/` — 튀르키예 여행 회화
- `/en/` — 영어 TOEIC 900+ (문법 10장 · 어휘 747 · 4단계 승급 모의시험 · 청해 10문항 · 오디오 2강 · PDF 2종)
- `/{jp,zh,es,en,tr}/vocab-appendix.html` — 품사별 단어장 부록 (각 언어 앱에서 연결, PDF 동봉)
- `/mock-bank/` — 실전 모의고사 문제 은행 370문항(TOEIC RC 200 · JLPT N2 60 · HSK 60 · DELE 50) + 공식 기출 자료실
- `/speaking-lab/` — 5개 언어 실전 롤플레이 · 말투 비교 · 쉐도잉 연습실
- `/shared/study-enhancer.js` — 공통 학습 강화 모듈 (발음 듣기 TTS · 오늘의 복습 SRS · 연속 학습일/일일 목표)
- `manifest.webmanifest`, `sw.js`, `icons/` — 루트 PWA 구성 (각 앱 폴더에도 자체 `manifest.webmanifest` + `icons/`가 있음)
- `vendor/hanzi-writer.min.js` — 획순 애니메이션·퀴즈 라이브러리 (MIT, `vendor/hanzi-writer.LICENSE.txt`)
- `jp/strokes/` — 일본어 획순 JSON 338자 (히라가나 46 · 가타카나 46 · 탁음·반탁음 25 · 한자 221) + `available.json`
- `zh/strokes/` — 중국어 획순 JSON 610자 (260개 어휘의 한자 + 회화·기본 문법·모의시험 예문의 모든 간체자) + `available.json`
  - 두 획순 데이터 모두 Arphic Public License/LGPL(각 폴더의 `README.txt`·`LICENSE-*.txt` 참고)이며 오프라인 캐시에 포함됩니다.

## 쓰기 연습 (태블릿 필기 · 획순)

`/jp/`(가나 탭·가나 상세 시트·한자 탭·한자 플래시카드)와 `/zh/`(한자 어휘 카드·회화 카드·"한자 쓰기 연습장" 버튼)에서 **✍️ 쓰기 연습**을 누르면 연습장이 열립니다.

- **🖊 자유 연습**: HTML5 캔버스 + Pointer Events(`touch-action:none`)로 S펜·애플펜슬·손가락 필기. 압력/속도 기반 선 두께, 田자/米자/없음 격자, 본보기 진하게/연하게/숨기기, 펜 색(검정·남색·빨강), 굵기(얇게·보통·굵게), 한 획 Undo, 전체 지우기, **연습 완료 ✓**(localStorage 저장)
- **▶ 획순 보기**: hanzi-writer 획순 애니메이션, 속도 0.5x/1x/1.5x, 다시 보기
- **✍️ 획순 테스트**: 한 획씩 순서·방향 판정 퀴즈(틀리면 힌트 표시·💡 힌트 버튼), 획 진행/틀린 횟수/정확도 표시, 완료 시 연습 완료 자동 체크
- 이전/다음 글자 이동, 글자 묶음(히라가나·가타카나·탁음·한자 221 / 어휘 한자·HSK 1~6급·회화 문장)과 글자 칩 선택, 다른 글자 직접 입력

## GitHub Pages 배포
1. 이 폴더의 내용을 저장소 루트(또는 `docs/`)에 커밋합니다.
2. 저장소 Settings → Pages에서 해당 브랜치/폴더를 선택합니다.
3. 올라간 HTTPS 주소를 Android Chrome에서 엽니다.
4. 오른쪽 위 ⋮ → **앱 설치**(또는 **홈 화면에 추가**). 앱을 열면 서비스 워커가 HTML·오디오·PDF를 캐시해 오프라인에서도 동작합니다.

첫 로드 후 캐시 용량: 약 20.6MB (HTML·오디오·PDF·획순 데이터·모의고사 문제 은행 포함).
