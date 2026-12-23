# 실전 모의고사 & 공식 기출 자료실 (`/mock-bank/`)

4개 언어 실전 모의고사 문제 은행(총 **370문항**)과 기관이 무료로 공개한 **공식 기출·샘플 자료실**을 담은 독립 폴더입니다.
루트 런처(`../index.html`)와 각 언어 앱에서는 `mock-bank/index.html` 또는 개별 페이지로 링크하면 됩니다.

## 페이지 구성

| 파일 | 내용 | 문항 수 | 제한시간 |
|---|---|---|---|
| `index.html` | 모의고사 & 공식 자료실 허브 | – | – |
| `en-toeic.html` | 🇺🇸 TOEIC RC 실전 풀세트 — 제1회(Part 5 30 + Part 6 16 + Part 7 54) + 제2회(동일) | **200** | 회차당 75분 |
| `jp-n2.html` | 🇯🇵 JLPT N2 실전 증량 세트 — 문자·어휘 20 + 문법·어순★ 20 + 중·장문 독해 20(지문 6편) | **60** | 70분 |
| `zh-hsk.html` | 🇨🇳 HSK 4~6급 실전 증량 세트 — 어휘·유의어 20 + 어순·문법 20 + 장문 독해 20(지문 6편) | **60** | 65분 |
| `es-dele.html` | 🇪🇸 DELE B2~C1 실전 증량 세트 — 어휘·관용구 15 + 접속법·고급 문법 15 + 논설·비평 독해 20(지문 5편) | **50** | 75분 |
| `official.html` | 📚 공식 기출·샘플 자료실 — JLPT · DELE · HSK · TOEIC 공식 배포처 링크 31개 (HTTP 200 검증) | – | – |

## 공통 기능

- **실전 타이머**: 시작/일시정지/리셋, 남은 시간 5분 이하 빨간 표시, 시간 종료 시 자동 채점(새로고침 중 만료돼도 자동 채점).
- **OMR 답안지**: 하단 `OMR 답안지` 버튼 → 4지선다 버블 그리드. 미응답 노란 표시, 버블 클릭으로 답 변경, 번호 클릭 시 해당 문제로 이동.
- **자동 채점**: 정답/오답/미응답 수, 정답률, 파트별 정답률, TOEIC RC 환산 참고 점수(495점 만점), 틀린 문제만 보기.
- **상세 해설**: 문항별 `해설 보기` 토글, 채점 후 `전체 해설 펼치기`. 정답 근거·오답 함정·지문 해석/번역 수록.
- **학습 토글**: JLPT는 후리가나 + 직독직해(한국어), HSK는 병음 + 한국어 번역, DELE는 한국어 번역.
- **자동 저장**: 답안·타이머·채점 상태·펼침 상태를 `localStorage`(`mockbank.v1.<exam>.<paper>`)에 저장, 새로고침 후 이어서 풀기.
- **오프라인**: 외부 라이브러리 없이 `mock-bank.css` + `mock-bank.js`만으로 동작(네트워크 요청 없음).

## 공식 자료실 원칙

- 기관이 직접 무료로 배포하는 공식 URL만 수록하고, `verify_links.py`로 실제 접속해 HTTP 200을 확인한 결과를 `official_links.json`에 기록합니다(2026-12-23 기준 31/31 HTTP 200).
- **JLPT(jlpt.jp)**는 2026-12-23 확인 시 사이트 전체가 유지보수 페이지(`maintenance.html`)로 임시 전환되어, 9개 JLPT 링크는 HTTP 200이지만 현재 PDF 대신 유지보수 안내가 열립니다. 페이지에 `유지보수 중` 배지로 표시했습니다. 복구 후 같은 주소에서 공식 문제집을 받을 수 있습니다.
- 저작권이 있는 비공개·유료 기출문제는 복제하지 않고, 한국 시험들이 매 회차 전 문항을 공개하지 않는 이유(주관사 정책·저작권)를 안내합니다.

## 검증

- Playwright(Chromium headless) E2E: `scratch/mock-bank/test_en.py`(TOEIC 200문항 전체 기능), `scratch/mock-bank/test_all.py`(JLPT/HSK/DELE/공식 자료실/허브/내부 링크) — 모두 콘솔 에러 0, 실패 요청 0.
- 데이터 검증: `scratch/mock-bank/validate_en.py` (문항 수·중복 stem·보기 4개·정답 분포) 및 빌드 시 정답 위치 균형 재배치(제1회·제2회 각 25/25/25/25, JLPT·HSK 각 15/15/15/15, DELE 13/13/12/12).

## 빌드 방법

소스는 `scratch/mock-bank/`에 있습니다.

```bash
cd scratch/mock-bank
python3 build.py                 # 전체 재빌드 (en, jp, zh, es, official, index)
python3 verify_links.py          # 공식 링크 HTTP 200 재검증 → official_links.json 갱신
python3 build.py official        # 검증 결과로 official.html 재생성
```

- 데이터: `en_s1_*.py` / `en_s2_*.py`, `jp_vocab.py`, `jp_grammar.py`, `jp_reading.py`, `zh_items.py`, `zh_reading.py`, `es_items.py`, `es_reading.py`
- 빌더/검증: `build.py`, `build_official.py`, `balance.py`, `verify_links.py`, `validate_en.py`, `test_en.py`, `test_all.py`
- `manifest.json`: 페이지별 문항 수·타이머·공식 링크 검증 요약
