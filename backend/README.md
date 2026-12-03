# RunningApp 백엔드

Node.js 24에서 실행합니다. SQLite 데이터는 기본적으로 `backend/data/runs.db`에 저장됩니다.

```powershell
node backend/server.mjs
```

서버는 저장소 루트에서 실행하며 `127.0.0.1:3000`에서 시작합니다.

## 러닝 분석용 OpenAI 설정

OpenAI 설명을 사용할 환경에서 서버 프로세스에 `OPENAI_API_KEY`와 `OPENAI_MODEL`을 설정합니다. 키는 서버의 비밀 환경변수에 보관하고, 모델은 해당 프로젝트에서 사용 가능하며 Responses API의 Structured Outputs를 지원하는 ID를 사용합니다. 로컬에서 `backend/.env.example`을 `backend/.env`로 복사해 설정했다면 `node --env-file=backend/.env backend/server.mjs`로 시작합니다.

설명 모듈은 서버가 확인한 구간 변화나 성장 지표만 보내고 근거 ID와 한국어 한 문장을 반환합니다. GPS 좌표, 이메일, 사용자 및 러닝 ID는 보내지 않습니다. 기본 통계에는 API 키가 필요하지 않습니다. 이 모듈은 분석 생성 API에서 연결하며, 화면을 열거나 러닝을 저장하는 흐름에서 모델을 호출하지 않습니다.

## 가입과 로그인

가입과 로그인은 `Content-Type: application/json`으로 이메일과 비밀번호를 보냅니다.

```json
{
  "email": "runner@example.test",
  "password": "<15자 이상의 비밀번호>"
}
```

| API | 성공 응답 | 동작 |
| --- | --- | --- |
| `POST /auth/register` | `201`과 `{"user":{"id":"<계정 UUID>","email":"runner@example.test"}}` | 계정을 생성합니다. 가입 후 로그인으로 토큰을 발급받습니다. |
| `POST /auth/login` | `200`과 `accessToken`, `tokenType`, `expiresAt`, `user` | 세션 토큰을 발급합니다. `tokenType`은 `Bearer`이고 `expiresAt`은 UTC ISO 8601입니다. |
| `GET /auth/me` | `200`과 `{"user": ...}` | 현재 토큰의 계정 정보를 반환합니다. |
| `POST /auth/logout` | `204` | 요청에 사용된 토큰을 폐기합니다. |

이메일은 앞뒤 공백을 제거하고 소문자로 저장합니다. 가입 비밀번호는 5자 이상이며 앞뒤 공백도 비밀번호의 일부입니다. 이메일과 비밀번호 형식이 맞지 않으면 `400 invalid_registration` 또는 `400 invalid_login`, 이미 등록된 이메일은 `409 email_unavailable`, 로그인 정보가 틀리면 `401 invalid_credentials`를 반환합니다. 가입·로그인 요청이 서버의 처리 한도를 넘으면 `429 too_many_requests`를 반환합니다.

앱은 로그인 응답의 토큰을 기기의 보안 저장소에 보관하고 `Authorization: Bearer <accessToken>`으로 전송합니다. 러닝, 초기 체력, 목표 API는 로그인 토큰에서 계정 ID를 확인합니다. 토큰은 7일 후 만료되며 로그아웃하거나 만료된 토큰으로 보호된 API를 호출하면 `401 unauthorized`를 반환합니다. 새로 로그인해도 계정 ID는 동일합니다.

오프라인 전송 대기 기록은 계정 ID별로 보관합니다. `401`을 받으면 기기 기록을 유지하고, 같은 계정으로 재로그인한 뒤 해당 계정의 기록을 재전송합니다.

비밀번호는 사용자별 salt와 scrypt 해시로 저장하고 세션 토큰은 SHA-256 해시로 저장합니다. 현재 구현은 로컬 개발과 앱 연동에 사용할 수 있습니다. 외부 배포에는 HTTPS와 이메일 소유 확인·계정 복구가 남아 있습니다.

기존 통합 테스트용 `RUN_API_TOKENS`는 선택 사항이며 `NODE_ENV=production`에서는 사용할 수 없습니다. 개발용 ID로 저장된 기록은 새 계정에 자동으로 연결되지 않습니다.

## 러닝 업로드

`POST /runs`에 `Authorization: Bearer <token>`과 `Content-Type: application/json`을 보냅니다.

| 요청 필드 | 타입 | 제약 |
| --- | --- | --- |
| `clientRunId` | 문자열 | 필수. 러닝마다 앱에서 발급한 고유 ID. 영문자, 숫자, `_`, `-`로 구성된 1~128자. UUID 권장. |
| `distanceMeters` | 정수 | 필수. 신규 기록은 미터 단위로 100 이상. |
| `movingSeconds` | 정수 | 필수. 초 단위, 1 이상. |
| `type` | 문자열 | 필수. `free`, `assessment` 또는 `mission`. |
| `missionId` | 문자열 또는 null | `mission`이면 서버에서 시작한 미션의 ID가 필수입니다. 그 외에는 생략하거나 `null`을 보냅니다. |
| `finishedAt` | 문자열 또는 null | 실제 주행 종료 시각. UTC ISO 8601 형식으로 전송합니다. 예를 들어 `2026-11-27T06:30:00.000Z`입니다. 구버전 앱은 생략하거나 `null`을 보낼 수 있습니다. |
| `cadence` | 객체 또는 null | 선택. 실제 걸음 수 `steps`와 센서 측정 시간 `measuredMilliseconds`를 보냅니다. 데이터가 없으면 생략하거나 `null`을 보냅니다. |

### 요청 예시

```json
{
  "clientRunId": "c45bbdbd-8481-4078-8104-ef4373ea8e21",
  "distanceMeters": 3000,
  "movingSeconds": 1260,
  "type": "assessment"
}
```

### 응답 예시

```json
{
  "id": "118a3c72-c42b-4d1b-afc7-ec6b7c6bb976",
  "clientRunId": "c45bbdbd-8481-4078-8104-ef4373ea8e21",
  "distanceMeters": 3000,
  "movingSeconds": 1260,
  "type": "assessment",
  "missionId": null
}
```

| 상태 | 의미 또는 오류 코드 | 앱 처리 |
| --- | --- | --- |
| `201 Created` | 새 기록 저장 | 서버 `id`를 저장하고 전송 대기를 해제합니다. |
| `200 OK` | 동일 기록 재전송. 최초 응답과 같은 서버 `id`를 반환합니다. | 전송 대기를 해제합니다. |
| `400 Bad Request` | `invalid_run` | 입력값을 확인합니다. |
| `400 Bad Request` | `run_too_short`. 신규 러닝이 100m 미만인 경우입니다. | 기록을 저장하지 않고 자동 재전송을 중단합니다. |
| `401 Unauthorized` | `unauthorized` | 유효한 인증으로 다시 시도합니다. |
| `409 Conflict` | `client_run_id_conflict`. 같은 사용자의 같은 ID에 다른 값이 들어온 경우로 기존 기록을 유지합니다. | 자동 재시도를 중단하고 충돌을 확인합니다. |
| `413 Content Too Large` | `payload_too_large`. 본문 최대 8,192바이트. | 요청 크기를 확인합니다. |
| `415 Unsupported Media Type` | `expected_json` | JSON 헤더와 본문을 확인합니다. |
| `500 Internal Server Error` | `storage_error` | 기기 기록을 유지하고 나중에 다시 전송합니다. |

오류의 응답 형식은 `{"error":"invalid_run"}`과 같습니다. 앱은 시작 시 만든 `clientRunId`와 완료 시 확정한 데이터를 함께 저장하고, 연결 끊김·응답 유실·서버 오류 후에도 그대로 재전송합니다.

미션 주행의 `201`과 `200` 응답에는 `missionResult`가 추가됩니다. 여기에는 `outcome`(`success` 또는 `failed`), `failReason`, `paceSecondsPerKm`, `goalAchieved`, `feedback`이 포함됩니다. 미달성도 저장에 성공했다면 `201`입니다.

오프라인에서 주행을 마치면 종료 시각을 기기에 기록하고 재전송에도 같은 값을 보냅니다. 서버는 밀리초가 없는 UTC 시각에도 `.000`을 붙여 저장합니다.

## 러닝 구간 업로드

러닝 요약을 저장한 뒤 응답의 서버 `id`로 `PUT /runs/:runId/segments`를 호출합니다. `Authorization: Bearer <token>`과 `Content-Type: application/json`을 사용합니다.

```json
{
  "clientRunId": "c45bbdbd-8481-4078-8104-ef4373ea8e21",
  "segments": [
    {"startDistanceMeters": 0, "endDistanceMeters": 100, "movingSeconds": 34, "valid": true},
    {"startDistanceMeters": 100, "endDistanceMeters": 115.3, "movingSeconds": 4.7, "valid": false}
  ]
}
```

구간은 1~1,000개이며 본문은 최대 128 KiB입니다. 거리는 미터, 이동 시간은 초 단위입니다. 소수, 부분 구간, 측정 공백을 허용합니다. 구간은 거리순으로 보내며 서로 겹치지 않아야 합니다. `valid: false`는 불완전한 측정임을 나타냅니다. 마지막 구간 끝과 구간 이동 시간 합은 요약의 거리와 시간을 넘지 않아야 합니다. 앱의 정수 변환을 고려해 거리는 최대 0.5m, 시간은 1초 미만까지 차이를 허용합니다.

| 상태 | 응답 |
| --- | --- |
| `201` / `200` | 처음 저장 / 동일 데이터 재전송. 두 응답 모두 `runId`, `clientRunId`, `segmentCount`를 반환합니다. |
| `400` | `invalid_run_segments`. 잘못된 필드, 구간 순서·범위 또는 요약과의 불일치입니다. |
| `401` / `404` | 인증 실패 / 해당 계정의 러닝을 찾을 수 없습니다. |
| `409` | `client_run_id_conflict` 또는 `run_segments_conflict`. 기존 데이터를 그대로 보관합니다. |
| `413` / `415` | `payload_too_large` / `expected_json`. |

구간은 SQLite `run_segments` 테이블에 러닝당 한 건으로 저장합니다. 구간 업로드가 실패해도 앞서 저장된 러닝 요약과 미션 결과는 유지됩니다.

`GET /runs/:runId/analysis`는 본인 러닝의 구간과 서버가 계산한 평균 페이스, 편차, 초반·후반 비교, 지속적인 속도 변화 구간을 반환합니다. 구간이 없거나 유효 구간이 부족하면 `200`과 `status: "insufficient_data"`를 반환하며, 계산할 수 없는 지표는 `null`입니다. 인증 실패는 `401`, 없거나 다른 계정의 러닝은 `404`입니다. 이 조회에는 OpenAI 키가 필요하지 않습니다.

유효 구간에는 전체 러닝과 같은 형식의 선택 `cadence`를 보낼 수 있습니다. 센서 측정 시간은 5초 이상이고 해당 러닝 또는 구간 이동 시간 이내여야 합니다. `GET /runs`와 분석 조회는 저장된 `cadence` 및 `cadenceSpm`을 반환하며, 실측값이 없는 값은 `null`입니다. 평균은 총걸음을 실제 센서 측정 시간으로 나눠 분당 걸음 수로 환산합니다.

구간 분석의 `cadenceComparison`은 초반과 후반 1/3에 케이던스를 측정한 100m 구간이 각각 2개 이상일 때 같은 구간의 페이스와 케이던스를 함께 반환합니다. 구간 수 기준은 앱의 데이터 품질 기준입니다. 걸음 빈도와 주행 속도의 관계를 관찰한 Burns 등의 연구와 개인의 선호 걸음 빈도를 기준으로 실험한 Heiderscheit 등의 연구를 참고했습니다. 이 비교에서 공통 목표 케이던스나 변화의 원인을 도출하지 않습니다. [Burns 등, 2019](https://pubmed.ncbi.nlm.nih.gov/30543498/) · [Heiderscheit 등, 2011](https://pmc.ncbi.nlm.nih.gov/articles/PMC3022995/)

## 러닝 기록 조회

`GET /runs?limit=20`은 Bearer 토큰에 해당하는 계정의 러닝 기록만 조회합니다. `limit`은 1~100이고 기본값은 20입니다. 응답은 `{"items":[...],"nextCursor":null}` 형식입니다. `nextCursor`에 값이 있으면 다음 요청의 `cursor`에 그대로 보냅니다. 잘못된 파라미터나 사용할 수 없는 커서는 `400 invalid_history_query`입니다.

각 항목에는 `id`, `clientRunId`, `distanceMeters`, `movingSeconds`, `type`, `missionId`, `finishedAt`, `averagePaceSecondsPerKm`, `missionResult`가 들어갑니다. 거리가 0이면 평균 페이스, 미션 결과가 없으면 `missionResult`는 `null`입니다.

실제 종료 시각이 최신인 기록부터 반환합니다. 시각이 같으면 서버 기록 ID로 정렬 순서를 고정합니다. 실제 종료 시각이 없는 과거 기록은 목록 뒤에 `finishedAt: null`로 표시됩니다.

## 기본 성장 분석 조회

`GET /analysis/growth`는 Bearer 토큰에 해당하는 계정의 최근 비교 가능한 러닝 최대 5건을 조회합니다. `status`는 `insufficient_data`(0~1건), `comparison`(2건), `trend`(3~5건)입니다. 응답은 비교 기간 `from`·`to`, 최신순 `runIds`, 평균 페이스 `averagePace`, 페이스 변동 `paceVariation`, 후반 감속 `lateSlowdown`과 반복된 속도 변화 `repeatedSpeedChanges`를 포함합니다. 각 지표는 사용한 기록 수를 반환하고, 비교할 수 없는 값은 `null`입니다.

조회 시 최신 저장 기록과 구간을 기준으로 계산합니다. OpenAI 호출 없이 사용할 수 있으며 인증되지 않은 호출은 `401`입니다.

### 선택형 AI 설명

`POST /runs/:runId/analysis`와 `POST /analysis/growth`는 인증된 계정의 현재 분석을 기준으로 AI 설명을 요청합니다. 요청 본문은 필요하지 않습니다. 기본 통계와 함께 `aiExplanation`이 반환되며, 상태는 `ready`, `no_features`, `unavailable`, `failed` 중 하나입니다. 성공한 설명은 분석 입력과 모델 버전별로 저장되고, GET은 이미 저장된 설명만 함께 반환합니다. 새 입력에는 이전 설명을 적용하지 않습니다.

캐시가 없는 생성 시도는 계정당 1분에 5회까지 허용하며, 한도에 도달하면 `429` 응답에도 기본 통계를 포함합니다. 모델 설정 누락이나 외부 API 오류에도 기본 통계를 반환합니다.

## 주간·월간 러닝 통계

`GET /stats?period=week&date=2026-11-27`은 Bearer 토큰에 해당하는 계정의 기간별 합계를 반환합니다. `period`는 `week` 또는 `month`이며, `date`는 보고 싶은 기간에 속하는 날짜(`YYYY-MM-DD`)입니다. 생략하면 한국 시간의 오늘을 사용합니다. 잘못된 기간이나 날짜는 `400 invalid_stats_query`를 반환합니다.

```json
{
  "period": "week",
  "timeZone": "Asia/Seoul",
  "startDate": "2026-11-23",
  "endDateExclusive": "2026-11-30",
  "runCount": 2,
  "totalDistanceMeters": 4000,
  "totalMovingSeconds": 1620,
  "averagePaceSecondsPerKm": 405
}
```

한국 시간 기준으로 주간은 월요일 00시부터 다음 월요일 00시 전까지, 월간은 매월 1일 00시부터 다음 달 1일 00시 전까지 집계합니다. 기간은 업로드 시점과 관계없이 `finishedAt`으로 결정합니다. 시각이 없는 기록은 목록에서 조회할 수 있으며 기간별 합계에서는 제외됩니다.

평균 페이스는 총 이동 시간(초)을 총 거리(km)로 나눠 반올림합니다. 기록이 없으면 합계는 0이고, 총 거리가 0이면 평균 페이스는 `null`입니다.

## 초기 체력 측정

`GET /assessment`는 인증된 사용자의 초기 측정 진행률을 반환합니다. 초기 측정으로 저장한 주행(`type: "assessment"`) 중 2,000m 이상인 기록을 최대 3회 집계합니다. 동일 러닝의 재전송은 한 번만 집계합니다.

```json
{
  "completedRuns": 2,
  "requiredRuns": 3,
  "status": "in_progress",
  "baselinePaceSecondsPerKm": null
}
```

세 번째 유효 기록이 저장되면 `status`는 `completed`입니다. 기준 페이스는 서버에 저장된 순서로 첫 세 유효 기록의 총 이동 시간(초)을 총 거리(km)로 나눈 뒤 정수로 반올림합니다. 네 번째 이후 주행은 최초 기준 페이스에 영향을 주지 않습니다.

## 활성 목표

`GET /goals/active`는 `200`과 `{"goal":null}` 또는 현재 활성 목표를 반환합니다. 초기 측정 중에도 목표를 설정할 수 있습니다.

`PUT /goals/active`는 JSON 요청으로 사용자당 목표 하나를 생성하거나 교체합니다.

| 목표 | 요청 예시 | 단위 |
| --- | --- | --- |
| 거리 | `{"type":"distance","targetDistanceMeters":5000}` | 미터 |
| 페이스 | `{"type":"pace","targetPaceSecondsPerKm":390}` | 초/km, 값이 작을수록 빠름 |

목표값은 양의 안전한 정수이며 요청에는 `type`과 해당 유형의 목표 필드만 포함합니다. 성공하면 `200`과 `goal`, `goalProgress`를 반환합니다. 잘못된 목표나 JSON에는 `400 invalid_goal`을 반환합니다. 업로드 API와 같은 Bearer 인증을 사용하며, 인증 실패 시 `401 unauthorized`입니다. JSON 요청의 헤더와 최대 크기 조건은 업로드 API와 같습니다.

목표가 있으면 GET과 PUT 모두 `goalProgress`를 반환합니다. `goalId`는 설정된 목표의 ID이고, `status`는 `active` 또는 `achieved`입니다. `achievedRunId`와 `achievedAt`에는 최초 달성 러닝 ID와 서버 저장 시각(UTC)이 들어갑니다. 달성 전에는 두 값이 `null`입니다. 같은 목표값을 다시 PUT하면 기존 ID와 상태가 유지됩니다. 목표값을 변경하면 새로운 ID를 발급합니다.

`GET /goals/achievements`는 로그인한 사용자의 달성 이력을 `{ "items": [...] }`로 최신 저장순으로 반환합니다. 항목은 `goalId`, `goal`, `achievedRunId`, `achievedAt`을 포함하며 활성 목표를 변경해도 조회할 수 있습니다. 목표 ID를 저장하기 전에 완료한 미션의 달성 여부는 기존 러닝 이력에서 확인할 수 있습니다.

## 미션 로직 연동

모든 호출에는 로그인 토큰을 사용합니다.

| API | 요청 | 성공 응답 |
| --- | --- | --- |
| `POST /missions/recommend` | `{"date":"2026-11-27"}` | `200`과 `locked`, `needs_goal` 또는 `ready` 상태. `ready`에는 `missions` 목록이 있고 각 미션의 `id`는 서버가 발급합니다. |
| `POST /missions/start` | `{"missionId":"<추천 응답의 id>"}` | `200`과 `{"mission": ...}`. 시작한 미션을 다시 요청해도 같은 조건을 반환합니다. |
| `POST /runs` | `type: "mission"`, 시작 응답의 `mission.id`를 `missionId`로 지정, 기존 러닝 필드 | 처음 저장하면 `201`, 동일 기록 재전송은 `200`. |

앱은 온라인에서 미션을 시작한 뒤 반환된 ID와 조건을 기기에 저장합니다. 달리는 동안 연결이 끊겨도 기록을 유지하고, 같은 계정으로 접속했을 때 같은 `clientRunId`와 `missionId`로 재전송합니다. 서버는 미션에 저장된 조건으로 판정하고 결과·러닝·훈련 상태를 한 트랜잭션에 반영합니다. 목표가 바뀐 뒤 이전 미션을 업로드하면 그 결과는 보존되지만 현재 훈련 상태는 갱신하지 않습니다.

활성 목표가 달성되면 이후 추천에서 그 목표 도전은 제외되며 일반 러닝 미션은 계속 받을 수 있습니다. `ready` 응답의 `goalProgress`로 달성 상태를 확인할 수 있습니다. 달성 전에 발급받았지만 시작하지 않은 동일 목표 도전은 `409 goal_already_achieved`를 반환합니다. 이미 시작한 미션은 이후에도 결과를 저장할 수 있습니다.

미션 ID가 없거나 다른 계정의 것이면 `404 mission_not_found`, 시작 전이면 `409 mission_not_started`, 완료한 미션에 새 기록을 올리면 `409 mission_already_completed`입니다. 동일 업로드 재전송은 예외로 기존 결과를 반환합니다.

## 테스트

저장소 루트에서 `node --test backend/server.test.mjs`를 실행합니다.

## 이메일 소유 확인 (후속 작업)

현재 가입은 이메일의 형식과 중복 등록 여부를 확인합니다. 실제로 존재하는 주소인지, 가입자가 그 주소의 메일을 받을 수 있는지는 확인하지 않습니다.

추가할 때는 다음 흐름을 사용합니다.

1. 가입 시 해당 주소로 일회용 인증 링크 또는 코드를 보냅니다. 서버는 인증값의 해시와 만료 시각을 계정에 연결해 보관합니다.
2. 사용자가 링크를 열거나 코드를 입력하면 서버가 유효 기간과 사용 여부를 확인하고, 성공 시 인증값을 폐기하면서 계정을 인증 완료로 표시합니다.
3. 앱은 인증 대기 상태와 재발송 안내를 표시합니다. 서버는 재발송과 확인 시도에 횟수 제한을 적용합니다.

## AWS 테스트 서버 배포

팀원이 `develop`에 `backend/` 또는 `mission/` 변경을 머지하면 EC2가 약 2분 간격으로 확인합니다. 후보 커밋의 백엔드와 미션 테스트가 모두 통과하면 해당 버전으로 서버를 재시작합니다. 시작 후 인증 API의 응답 검사에 실패하면 이전 코드로 돌아갑니다.

운영 DB는 `/var/lib/runningapp/runs.db`에 유지되며 배포 직전에 `/var/backups/runningapp/`에 백업됩니다. DB 스키마 변경은 기존 데이터와 이전 서버 버전의 호환성을 고려해야 합니다. 테스트 계정 초기화는 배포와 별도 작업입니다.

서버 관리자는 `systemctl list-timers runningapp-deploy.timer`로 다음 검사 시각을, `journalctl -u runningapp-deploy`로 테스트와 배포 결과를, `readlink -f /opt/runningapp-live`로 실행 중인 릴리스를 확인할 수 있습니다. EC2에 설치한 배포 스크립트의 원본은 `ops/deploy-develop.sh`입니다.
