# F1 레이스 리플레이

지난 F1 레이스를 실제 기록으로 다시 돌려 보는 PC용 웹앱입니다. 20대 안팎의 차가 트랙 위 어디를 달렸는지 2D 지도에서 재생하고, 순위, 타이어, 피트스톱을 같은 시각에 맞춰 보여줍니다.

2023년부터 2026년까지의 그랑프리 결승을 골라 볼 수 있습니다. 경기 기록은 공개 자료인 [OpenF1](https://openf1.org)에서 받습니다.

### 할 수 있는 것

| 기능 | 내용 |
|---|---|
| 트랙 재생 | 지도나 위성사진 위에서 모든 차의 움직임을 1~60배속으로 재생 |
| 순위표 | 그 시점의 순위와 간격, 타이어. 순위가 오르면 빨간 화살표, 내리면 파란 화살표 |
| 타임라인 | 추월, 피트, 사고·페널티, 세이프티카 구간. 차를 고르면 그 차의 기록만 표시 |
| 텔레메트리 | 고른 드라이버의 속도, 기어, 스로틀, 브레이크 기록과 경력 |
| 비교 | 두 드라이버의 간격과 랩타임 |
| 피트 | 피트인한 이유, 3D 차량 모형에 문제가 의심되는 부위 표시, 타이어를 다르게 바꿨을 때의 결과 추정 |
| 예측 | 고른 랩부터 남은 레이스를 2,000번 계산해 순위 확률 표시. 세이프티카가 나오는 상황도 가능 |

## 실행 방법

**필요한 것:** [Node.js](https://nodejs.org) 24 이상, 인터넷 연결, 크롬이나 엣지 같은 최신 브라우저

1. 터미널에서 코드를 내려받고 그 폴더로 이동합니다. Git이 없으면 GitHub의 `Code → Download ZIP`으로 받아 압축을 풀어도 됩니다.
   ```
   git clone https://github.com/Meow-Lee/f1-replay.git
   cd f1-replay
   ```
2. 처음 한 번만 필요한 패키지를 설치합니다.
   ```
   npm install
   ```
3. 앱을 켭니다.
   ```
   npm start
   ```
4. 브라우저에서 http://localhost:5180 을 엽니다.

끄려면 터미널에서 `Ctrl + C`를 누릅니다.

### 잘 안 될 때

| 증상 | 해결 |
|---|---|
| `포트 5180을 이미 쓰고 있습니다` | 이미 켜져 있는지 먼저 확인합니다. 다른 포트로 켜려면 PowerShell에서 `$env:PORT=5181; npm start` |
| PowerShell에서 `스크립트를 실행할 수 없으므로` 오류 | `npm` 대신 `npm.cmd`를 씁니다. 예: `npm.cmd start` |
| 위성사진이 안 나옴 | 인터넷 연결을 확인하고 `위성`을 다시 누릅니다. 그동안은 지도로 볼 수 있습니다 |

## 사용 방법

1. 시즌을 고르고 경기를 누릅니다. `저장됨`은 이미 받아 둔 경기입니다.
2. 처음 여는 경기는 기록을 내려받습니다. 보통 1분 안에 재생할 수 있고, 텔레메트리는 재생하는 동안 이어서 받습니다.
3. 순위표나 트랙에서 차를 누르면 그 차의 기록이 오른쪽과 아래 타임라인에 나옵니다. `전체 경기`를 누르면 돌아갑니다.
4. 타임라인의 표시를 누르면 그 순간으로 이동합니다. 피트 표시를 누르면 `피트` 탭도 열립니다.

| 키 | 동작 |
|---|---|
| 스페이스 | 재생, 정지 |
| ← → | 10초 이동 |
| Shift + ← → | 이전 랩, 다음 랩 |
| ↑ ↓ | 배속 변경 |

**저장 공간:** 받은 경기는 `data/<경기 번호>/`에 남아 다음부터 바로 열립니다. 경기당 25~35MB이고, 그 폴더를 지우면 다음에 열 때 다시 받습니다.

## 데이터와 한계

- 경기 기록: [OpenF1](https://openf1.org)(CC BY-NC-SA 4.0, 비상업). 일부 경기는 원본의 차량 위치가 비었거나 띄엄띄엄하며, 그런 구간은 화면에 알립니다.
- 드라이버 경력: [Jolpica](https://github.com/jolpica/jolpica-f1)(CC BY-NC-SA 4.0, 비상업). 보고 있는 경기 직전까지의 기록만 셉니다. "예선 1위"는 예선 결과 기준이라 공식 폴 포지션 횟수와 조금 다를 수 있습니다.
- 하이라이트: F1 공식 유튜브 영상으로 연결합니다. 공식 영상은 다른 사이트 안에서 재생이 막혀 있습니다.
- 피트인 이유와 차체 상태: 심판 기록과 정차 시간으로 가립니다(`server/pit-reason.ts`, `src/engine/damage.ts`). 파손을 직접 적은 기록은 없어서 `추정`(충돌 뒤 긴 정차)과 `부위 모름`(긴 정차나 손상 기록만 있음)으로 나눠 표시합니다.
- 코너 번호와 지도 방향: MultiViewer
- 서킷 좌표: [f1-circuits](https://github.com/bacinger/f1-circuits) (MIT, `server/circuits.LICENSE`). 기록된 주행선을 실제 지도에 맞추는 데 씁니다.
- 차량 사진: 위키미디어 공용의 자유 이용 사진. 촬영자와 라이선스는 `src/photos.json`에 있고 화면에도 표시합니다.
- 위성사진: Esri World Imagery

### 예측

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

### 차량 모형

`피트` 탭의 차는 코드로 만든 일반 모형입니다(`src/engine/car3d.ts`). 2023~2025년과 2026년 두 가지이며, 축거와 폭, 날개와 바닥의 자리는 FIA 기술 규정([2022년판](https://api.fia.com/sites/default/files/2022_formula_1_technical_regulations_-_iss_3_-_2021-02-19.pdf), [2026년판](https://api.fia.com/system/files/documents/fia_2026_f1_regulations_-_section_c_technical_-_iss_17_-_2026-04-28.pdf))의 좌표를 따릅니다. 그 안의 곡면은 직접 정한 것이라 팀마다 다른 실제 모양과는 다르고, 로고와 스폰서는 넣지 않았습니다. WebGL을 쓸 수 없으면 캔버스에 간단히 그립니다(`src/engine/cargl.ts`).

## 라이선스

- **코드:** [MIT](LICENSE)
- **경기 기록과 드라이버 경력에서 만든 파일**(`src/model.json`, `src/forecast.json`, `src/profiles.json`): 원본과 같은 [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). 상업적으로 쓸 수 없습니다.
- **차량 사진**(`public/photos/`): 사진마다 CC BY-SA. 촬영자, 라이선스, 원본 주소는 `src/photos.json`에 있습니다.
- **서킷 좌표**(`server/circuits.geojson`): MIT, `server/circuits.LICENSE`

Formula 1과 관련 없는 비공식·비상업 프로젝트입니다. F1과 팀 이름은 각 소유자의 상표입니다.

> This website is unofficial and is not associated in any way with the Formula 1 companies. F1, FORMULA ONE, FORMULA 1, FIA FORMULA ONE WORLD CHAMPIONSHIP, GRAND PRIX and related marks are trade marks of Formula One Licensing B.V.

## 개발자용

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

### 예측 모델 다시 만들기

경기가 늘어나면 아래 순서로 다시 만듭니다.

```
node scripts/fetch-laps.ts               # 모든 경기의 랩 기록을 data/laps/에 받기
node scripts/fit-model.ts                # src/model.json
node scripts/check-forecast.ts --write   # 순위 예측을 시험하고 src/forecast.json에 적기
node scripts/check-strategy.ts           # 타이어 가정을 시험하기
```

### 새 시즌이나 서킷 추가

- 차량 사진: `scripts/fetch-photos.ts`의 표에 팀과 차량을 더하고 `node scripts/fetch-photos.ts`를 실행합니다. 자유 이용 라이선스가 아니면 받지 않습니다.
- 서킷: `node scripts/check-circuits.ts 2027`로 지도와 맞는지 확인합니다. 맞지 않으면 `server/circuits.geojson`을 새 버전으로 바꿉니다.
- 드라이버 경력: `data/jolpica/`를 지우고 `node scripts/fetch-profiles.ts`를 실행합니다. 몇 분 걸립니다.
- 하이라이트: `src/highlights.json`에 `"session_key": "유튜브 영상 ID"`를 더하고 `node scripts/check-highlights.ts`로 공식 영상인지 확인합니다. 없는 경기는 유튜브 검색으로 연결됩니다.

### 웹사이트로 공개하기 전에

- **위성사진:** 지금 쓰는 주소는 계정 없이 여는 개인용 설정입니다. 공개하려면 Esri(ArcGIS Location Platform) 약관을 확인하고 계정 키를 쓰는 주소로 바꿔야 합니다. 주소는 `src/components/TrackCanvas.tsx`의 `tileUrl` 한 곳에 있습니다. 이 사진은 저장해서 배포할 수 없습니다.
- **경기 기록:** 비상업 조건이라 광고나 유료 기능을 넣을 수 없습니다.
