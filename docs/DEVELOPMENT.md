# 개발 문서

앱을 고치거나 계산 방법이 궁금한 사람을 위한 문서입니다. 앱을 쓰는 방법은 [README](../README.md)에 있습니다.

## 명령과 폴더

```
npm run dev                  # 고치면 바로 반영되는 개발 서버
npm test                     # 자동 테스트
npm run typecheck
npm run fetch -- 11436 9693  # 경기를 미리 내려받기 (OpenF1 session_key)
npm run verify               # 저장된 경기를 공식 결과와 대조
npm run build:public         # 공개용 파일을 dist-public/에 만들기
```

| 폴더 | 내용 |
|---|---|
| `server/` | OpenF1에서 기록을 받아 `data/<session_key>/`에 재생용 파일로 변환 |
| `shared/` | 서버와 화면이 함께 쓰는 형식 |
| `src/engine/` | 재생 시계, 위치 보간, 순위와 예측 계산. 화면과 독립적 |
| `src/components/` | 화면 |
| `scripts/` | 자료 준비와 시험 |
| `test/` | 자동 테스트 |

- 저장 형식을 바꾸면 `shared/types.ts`의 `FORMAT_VERSION`을 올립니다. 저장된 원본으로 자동 변환되므로 다시 내려받지 않습니다.

## 예측 모델 다시 만들기

경기가 늘어나면 아래 순서로 다시 만듭니다.

```
node scripts/fetch-laps.ts               # 모든 경기의 랩 기록을 data/laps/에 받기
node scripts/fit-model.ts                # src/model.json
node scripts/check-forecast.ts --write   # 순위 예측을 시험하고 src/forecast.json에 적기
node scripts/check-strategy.ts           # 타이어 가정을 시험하기
```

## 새 시즌이나 서킷 추가

- 차량 사진: `scripts/fetch-photos.ts`의 표에 팀과 차량을 더하고 `node scripts/fetch-photos.ts`를 실행합니다. 자유 이용 라이선스가 아니면 받지 않습니다.
- 서킷: `node scripts/check-circuits.ts 2027`로 지도와 맞는지 확인합니다. 맞지 않으면 `server/circuits.geojson`을 새 버전으로 바꿉니다.
- 드라이버 경력: `data/jolpica/`를 지우고 `node scripts/fetch-profiles.ts`를 실행합니다. 몇 분 걸립니다.
- 하이라이트: `src/highlights.json`에 `"session_key": "유튜브 영상 ID"`를 더하고 `node scripts/check-highlights.ts`로 공식 영상인지 확인합니다. 없는 경기는 유튜브 검색으로 연결됩니다.

## 웹사이트로 공개하기 전에

- **위성사진:** 지금 쓰는 주소는 계정 없이 여는 개인용 설정입니다. 공개하려면 Esri(ArcGIS Location Platform) 약관을 확인하고 계정 키를 쓰는 주소로 바꿔야 합니다. 주소는 `src/components/TrackCanvas.tsx`의 `tileUrl` 한 곳에 있습니다. 이 사진은 저장해서 배포할 수 없습니다.
- **경기 기록:** 비상업 조건이라 광고나 유료 기능을 넣을 수 없습니다.

## 예측

`예측` 탭은 고른 랩까지의 기록만으로 남은 레이스를 2,000번 돌려 순위 확률을 보여줍니다. `피트` 탭은 그 피트스톱에서 타이어나 랩을 바꿨을 때의 시간 차이를 계산합니다.

- **모델:** 2023~2026년 93경기의 랩 기록으로 타이어 속도와 마모, 연료, 추월 난이도, 피트와 세이프티카 경향을 맞춥니다(`scripts/fit-model.ts` → `src/model.json`). 보고 있는 경기는 빼고 맞춘 값을 씁니다.
- **타이어 가정:** 그 경기의 기록이 먼저이고, 모자라면 다른 경기의 값을 섞어 `추정`으로 표시합니다(`src/engine/strategy.ts`, `src/engine/pool.ts`).
- **남은 레이스:** 20대를 한 랩씩 함께 돌립니다(`src/engine/simulate.ts`).

맞힐 경기를 빼고 시험한 결과입니다. 단순한 예측보다 나은 것만 켰습니다.

| 시험 | 이 방법 | 단순한 예측 | 화면 |
|---|---|---|---|
| 중간 시점에서 끝 순위(74경기 222번) | 평균 1.44계단 차이 | 1.89계단(지금 순위 그대로) | 켬 |
| 세이프티카가 나온 뒤의 끝 순위(25번) | 2.09계단 | 2.47계단 | 켬, 우승 확률은 단순한 예측보다 나빠 숨김 |
| 안 쓴 하드 타이어(랩당) | 0.383초 | 0.401초 | 켬 |
| 안 쓴 미디엄(랩당) | 0.382초 | 0.388초 | 끔, 73경기 중 38경기만 나음 |
| 안 쓴 소프트(랩당) | 0.405초 | 0.397초 | 끔 |
| 기록이 적은 경기(랩당) | 0.332초 | 0.357초(그 경기 기록만) | 켬 |
| 본 것보다 1.5배까지 긴 스틴트(랩당) | 0.439초 | 0.576초 | 켬 |

- 비가 온다는 가정은 경기 중간에 비가 온 기록이 너무 적어 시험할 수 없어서 넣지 않았습니다. 비 온 경기의 타이어 가정도 하지 않습니다.
- `피트` 탭의 가정은 앞차에 막히는 시간과 다른 팀의 대응을 계산하지 않습니다. 이후 세이프티카나 적기가 나오면 그 앞까지만 비교합니다.

## 차량 모형

`피트` 탭의 차는 코드로 만든 일반 모형입니다(`src/engine/car3d.ts`). 2023~2025년과 2026년 두 가지이며, 축거와 폭, 날개와 바닥의 자리는 FIA 기술 규정([2022년판](https://api.fia.com/sites/default/files/2022_formula_1_technical_regulations_-_iss_3_-_2021-02-19.pdf), [2026년판](https://api.fia.com/system/files/documents/fia_2026_f1_regulations_-_section_c_technical_-_iss_17_-_2026-04-28.pdf))의 좌표를 따릅니다. 그 안의 곡면은 직접 정한 것이라 팀마다 다른 실제 모양과는 다르고, 로고와 스폰서는 넣지 않았습니다. WebGL을 쓸 수 없으면 캔버스에 간단히 그립니다(`src/engine/cargl.ts`).
