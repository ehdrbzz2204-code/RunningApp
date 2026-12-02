# 미션 로직

초기 체력 측정 결과, 활성 목표, 이전 수행 결과를 바탕으로 미션을 추천하고 판정하는 규칙과 테스트를 둡니다. 기능 작업은 `feature/mission`에서 진행하고 `develop`으로 PR을 엽니다.

| 파일 | 내용 |
| --- | --- |
| `mission-logic.mjs` | 추천·판정·난이도 조정 규칙. 저장소와 네트워크에 의존하지 않는 순수 함수만 있습니다. 백엔드가 import해서 씁니다. |
| `mission-logic.test.mjs` | 테스트. 입력 형식이 어긋나지 않는지 보려고 백엔드 `runner-profile.mjs`를 직접 불러옵니다. |
| `android/MissionProgress.kt` | 러닝 측정 화면의 진행률 계산. `trackMission`과 규칙이 같습니다. 앱 모듈에 복사해서 씁니다. |

단위와 필드 이름은 백엔드 API와 같습니다. 거리는 `…Meters`, 시간은 `movingSeconds`, 페이스는 `…PaceSecondsPerKm`(초/km)입니다.

## 테스트

저장소 루트에서 `node --test mission/mission-logic.test.mjs`를 실행합니다.

## 함수

| 함수 | 입력 | 출력 | 요구사항 |
| --- | --- | --- | --- |
| `recommendMissions({ assessment, goal, trainingState, date })` | `summarizeAssessment()` 결과, `getActiveGoal()` 결과, 저장된 훈련 상태(처음이면 `null`), 사용자 날짜 `"YYYY-MM-DD"` | `locked` / `needs_goal` / `ready` 응답 | FR-04, UC-02 2a |
| `evaluateMission(mission, run)` | 미션, `{ distanceMeters, movingSeconds }` | 성공·미달성과 실제 기록 | UC-02 5, 4a-1·2 |
| `applyMissionResult({ trainingState, goal, mission, result })` | 판정 결과 | 새 `trainingState`, 결과 화면 문구, `goalAchieved` | UC-02 4a-3·4 |
| `validateGoal(goal, assessment)` | `normalizeGoal()`을 통과한 목표 | `{ valid, errors[], warnings[] }`. 각 항목은 `{ code, message }` | FR-03 |
| `adjustStateForGoal(trainingState, goal)` | 목표를 바꿨을 때 | 새 목표에 맞춘 훈련 상태 | FR-03 |
| `trackMission(mission, { distanceMeters, movingSeconds, gpsAvailable })` | 러닝 중 측정값 | 진행률, 남은 거리, 페이스 상태, 남은 구간 필요 페이스 | S-02 |
| `fitnessLevel(baselinePaceSecondsPerKm)` | 기준 페이스 | `{ level: 1~5, label }` | FR-01 |

같은 입력이면 항상 같은 미션이 나옵니다. 다만 미션 결과가 반영되면 훈련 상태가 바뀌므로, 같은 날 미션을 고정하려면 그날 처음 추천할 때의 훈련 상태로 호출해야 합니다(백엔드 반영 필요, 아래 "다른 담당과 맞출 것" 참고).

목표 도전에 성공하면 훈련 상태의 `achievedGoal`에 그 목표가 기록됩니다. 같은 목표로는 도전 미션을 다시 내지 않고, 목표 이내의 유지 미션과 함께 `goalAchieved: true`, `message`(새 목표 안내)를 반환합니다. 목표를 바꾸면 새 목표를 향해 다시 진행합니다.

백엔드는 목표 ID별 달성 여부(`goalProgress`)를 따로 저장합니다. `recommendMissions`에 `goalAchieved`(선택)를 넘기면 그 값을 우선합니다. 서버가 "달성 전"이라고 하면 훈련 상태의 예전 달성 기록도 지웁니다(예: 목표를 바꿨다가 되돌려 새 목표 ID가 된 경우).

## 백엔드 연동 제안

### 1. 훈련 상태 저장

`active_goals`와 같은 형식으로 사용자당 한 행을 둡니다. 값은 `recommendMissions`·`applyMissionResult`가 돌려준 `trainingState`를 JSON 그대로 저장하면 됩니다.

```sql
CREATE TABLE IF NOT EXISTS training_states (
  user_id TEXT PRIMARY KEY NOT NULL,
  payload TEXT NOT NULL
) STRICT;
```

### 2. `GET /missions/today?date=YYYY-MM-DD`

```js
import { recommendMissions } from "../mission/mission-logic.mjs";

const assessment = summarizeAssessment(storage.getAssessmentRuns(userId, assessmentRequirements));
const result = recommendMissions({
  assessment,
  goal: storage.getActiveGoal(userId),
  trainingState: storage.getTrainingState(userId), // 없으면 null
  date,                                            // 앱이 기기 날짜로 보냄
});
if (result.status === "ready") storage.putTrainingState(userId, result.trainingState);
const { trainingState, ...body } = result;         // 훈련 상태는 응답에서 빼도 됩니다
reply(response, 200, body);
```

응답 예시:

```json
{
  "status": "ready",
  "date": "2026-11-26",
  "fitness": { "level": 2, "label": "초급", "baselinePaceSecondsPerKm": 432 },
  "missions": [
    {
      "id": "2026-11-26-0-easy", "date": "2026-11-26", "type": "easy",
      "title": "편안하게 2.5km 달리기",
      "description": "옆 사람과 대화할 수 있을 정도의 속도로 꾸준히 달려요.",
      "targetDistanceMeters": 2500,
      "maxPaceSecondsPerKm": 537, "minPaceSecondsPerKm": 447, "recommendedPaceSecondsPerKm": 492
    }
  ]
}
```

| `status` | 추가 필드 | 앱 화면 |
| --- | --- | --- |
| `locked` | `completedRuns`, `requiredRuns`, `remainingRuns`, `message` | 미션 잠김 (오류나 빈 목록이 아님) |
| `needs_goal` | `fitness`, `message` | 목표 설정으로 유도 |
| `ready` | `date`, `fitness`, `missions[]` | 오늘의 미션. 앱의 `MissionRecommendation(title, description)`에 그대로 매핑 |

### 3. 미션 주행 판정

백엔드는 추천할 때 사용자별 미션의 조건을 저장하고 ID를 발급합니다. `POST /runs`로 미션 주행이 들어오면 해당 사용자가 시작한 미션의 저장된 조건으로 `evaluateMission`과 `applyMissionResult`를 호출합니다. 러닝·판정 결과·훈련 상태는 한 트랜잭션에서 처리하며, 동일한 `clientRunId`를 재전송하면 저장된 결과를 반환합니다.

요청과 응답 형식은 [백엔드 API 명세](../backend/README.md#미션-로직-연동)를 참고하세요.

### 4. 목표 저장

`PUT /goals/active`에서 `normalizeGoal` 다음에 `validateGoal(goal, assessment)`를 호출합니다. `errors`가 있으면 `400`을 반환하고, `warnings`는 응답에 넣어 앱이 안내하게 합니다. 목표를 바꾼 뒤에는 저장된 훈련 상태가 있으면 `adjustStateForGoal`로 갱신합니다.

## 규칙 요약

- **초기 측정 거리**: 완전 초보자를 고려해 3km에서 **2km**로 줄였습니다(`assessmentDistanceMeters`). 걷기·휴식 허용, 시간 제한 없음은 그대로입니다.
- **체력 레벨**: 2km 기준 페이스로 정합니다. 5′07″ 이하는 5, 5′51″ 이하는 4, 6′50″ 이하는 3, 7′48″ 이하는 2, 그보다 느리면 1입니다. 짧은 거리는 같은 사람도 페이스가 빨라지므로, 3km 기준 경계(5′15″ / 6′00″ / 7′00″ / 8′00″)를 Riegel 거리 환산식으로 약 2.4% 당긴 값입니다.
- **한 번의 거리 상한**: 어떤 미션도 지금까지 실제로 달린 가장 긴 거리(`longestRunMeters`, 처음엔 측정 거리 2km)의 +10%를 넘지 않습니다. 한 번의 러닝이 최근 30일 최장 거리보다 10% 넘게 길면 과사용 부상이 늘었다는 코호트 연구(PMID 40623829)를 따른 규칙입니다. 미달성 기록도 실제로 달린 거리로 반영합니다.
- **시작 거리 (실력 반영)**: 초기 측정 3회 중 실제로 가장 길게 달린 거리(`assessment.longestRunMeters`)를 시작점으로 씁니다. 값이 없거나 2km보다 짧으면 2km로 봅니다.
  - 거리 늘리기: 최장 거리 +10% (2km만 달렸으면 2.2km, 5km를 달렸으면 5.5km)
  - 편안한 러닝: 레벨별 상한 1.5 / 2 / 2.5 / 3.5 / 4.5km와 최장 거리 중 작은 값
  - 템포: 레벨별 상한 1 / 1.5 / 1.5 / 2.5 / 3km와 최장 거리 중 작은 값
  - 페이스 기준이 빨라도 실제로 달려 본 거리 이상은 처음부터 주지 않습니다. 실력은 시작 거리(측정 때 달린 거리)와 페이스로 반영합니다.
- **시작 페이스**: 편한 페이스는 기준 페이스 +60초, 템포 페이스는 −5초입니다.
- **템포 페이스 범위**: 성공·실패로 조정되더라도 아래 범위 안에서만 움직입니다.
  - 빠른 쪽: 페이스 목표면 목표 페이스까지, 거리 목표면 측정 기준 페이스의 80%(20% 빠르게)까지(`tempoDistanceGoalFastestRatio`). 둘 다 3′00″/km보다 빠르게는 하지 않습니다(`tempoFastestPaceSecondsPerKm`).
  - 느린 쪽: 측정 기준 페이스 +30초/km까지(`tempoSlowestOffsetSeconds`).
- **목표 도전 조건**: 거리 목표는 장거리 미션 거리가 목표 거리에 닿고 **직전 장거리 쪽 미션이 성공**했을 때, 페이스 목표는 템포가 목표 +5초 이내이고 **직전 페이스 쪽 미션이 성공**했을 때 나옵니다. 같은 날 다른 쪽 미션의 실패는 영향을 주지 않습니다(`lastLongSucceeded`, `lastPaceSucceeded`).
- **오늘의 미션**: 매일 장거리(거리 늘리기) 1개와 페이스 미션 1개를 냅니다. 페이스 미션은 템포 러닝이고, 페이스 목표에 30초 이내로 가까워지면 격일로 목표 페이스 체험이 나옵니다. 실력이 목표에 닿으면 목표 도전 미션이 같은 쪽 자리를 대신합니다(거리 목표 → 장거리 자리, 페이스 목표 → 페이스 자리). 같은 쪽 미션(장거리 쪽: 장거리·거리 목표 도전 / 페이스 쪽: 템포·목표 페이스 체험·페이스 목표 도전)을 2회 연속 미달성하면 다음에는 회복 러닝(편한 거리의 80%, 최소 1km·최대 2km `recoveryMaxMeters`) 1개만 냅니다(`longFailStreak`, `paceFailStreak`). 회복 러닝은 결과와 상관없이 한 번 하면 끝나고, 연속 미달성은 새로 셉니다.
- **목표에 맞춘 상한**: 거리 목표면 목표 거리를 넘는 미션을 만들지 않습니다. 페이스 목표면 목표보다 빠르게 훈련시키지 않습니다. 페이스 목표의 기준 거리는 5km입니다(`paceGoalReferenceMeters`).
- **판정**: 목표 거리의 98% 이상을 달리고 평균 페이스가 `maxPace` 이하면 성공입니다. `minPace`보다 빠르면 실패가 아니라 안내만 합니다.
- **성공했을 때**:
  - 거리 늘리기는 +10% 이내로 100m 단위로 늘어납니다(2.2 → 2.4 → 2.6 → 2.8 → 3 → 3.3km…). 템포는 −3초 빨라집니다.
  - 회복 러닝 거리는 장거리 미션과 회복 러닝을 합쳐 2회 연속 성공할 때마다 +250m 늘어나되(`recoveryGrowthStreak`), 한 번의 거리 상한을 넘지 않습니다. 둘 중 하나라도 미달성이면 다시 셉니다. 페이스 쪽 결과는 세지 않습니다.
  - 장거리 미션을 미션보다 길게 달려서 성공하면 다음 장거리 거리가 실제 달린 거리까지 따라 올라갑니다(상한 동일). 템포 등 다른 미션 결과로는 장거리 거리가 바뀌지 않습니다.
  - 매일 성공할 때 목표까지 걸리는 기간 예: 측정 때 2km만 달렸으면 5km 20일·10km 36일, 3km를 달린 중급이면 10일·26일, 5km를 달린 중상급이면 2일·14일.
- **미달성했을 때**:
  - 목표 거리의 90% 이상 달렸으면 같은 거리로 재도전합니다.
  - 그보다 짧으면 다음 거리를 줄이되 최대 20%까지만 줄입니다(80% 값을 250m 단위로 올림).
  - 페이스가 느렸으면 느린 만큼의 절반을 완화합니다.
  - 같은 쪽 미션을 2회 연속 미달성하면 다음에는 회복 러닝 1개만 줍니다.

수치는 모두 `missionRules`와 파일 상단 표에 모여 있어서, 실제로 달려 본 뒤 조정할 수 있습니다.

## 변경 사항 (2026-12-01)

미션 로직(`mission-logic.mjs`)만 바꿨습니다. 백엔드 서버 코드와 앱 코드는 그대로이며, 서버를 다시 시작하면 적용됩니다. 이미 추천돼 저장된 미션은 예전 제목·조건 그대로이고, 새로 추천되는 미션부터 바뀝니다.

| 항목 | 이전 | 변경 후 |
| --- | --- | --- |
| 하루 미션 | 편안한 러닝 + (거리 늘리기 또는 템포, 격일) | 장거리 + 페이스 미션 (매일) |
| 목표 도전 미션 자리 | 두 번째 미션 자리 | 거리 목표 → 장거리 자리, 페이스 목표 → 페이스 자리 |
| 목표 도전 조건 | 직전 미션(종류 무관)이 성공 | 목표와 같은 쪽의 직전 미션이 성공 (`lastLongSucceeded`, `lastPaceSucceeded`) |
| 템포 페이스 빠른 쪽 한계 | 거리 목표 3:00/km, 페이스 목표 목표 페이스 | 거리 목표 측정 기록 −20%, 페이스 목표 목표 페이스. 둘 다 3:00/km보다 빠르지 않음 |
| 템포 페이스 느린 쪽 한계 | 없음 (실패가 이어지면 계속 느려짐) | 측정 기록 +30초/km |
| 템포 거리 증가 | 전체 연속 성공 3회마다 +250m | 템포 연속 성공 3회마다 +250m (`tempoSuccessStreak`) |
| 장거리 거리 따라 올리기 | 어떤 미션이든 길게 달려 성공하면 장거리 거리도 올림 | 장거리 미션을 길게 달려 성공했을 때만 |
| 회복 러닝 조건 | 종류 무관 2회 연속 미달성 | 같은 쪽 미션 2회 연속 미달성 → 회복 러닝 1개만 (`longFailStreak`, `paceFailStreak`) |
| 회복 러닝 이후 | 다음 성공 때 해제 | 결과와 상관없이 한 번 하면 끝, 연속 미달성 새로 셈 |
| 회복 러닝 거리 증가 | 편안한 러닝 2회 연속 성공마다 +250m | 장거리·회복 러닝 합쳐 2회 연속 성공마다 +250m (`recoveryGrowthStreak`) |
| 회복 러닝 거리 범위 | 편한 거리의 80%, 최소 1km | 편한 거리의 80%, 1~2km (`recoveryMaxMeters`) |
| 페이스 표기 | `5′55″` | `5:55/km` |
| 피드백 문구 | 범위 끝에서도 "빨라져요/완화했어요" | 범위 끝이면 "유지해요/그대로 두고 다시 도전해요" |

훈련 상태에 `baselinePaceSecondsPerKm`(측정 기준 페이스)와 위 괄호의 값들이 추가됐습니다. 값이 없는 예전 저장 상태도 동작합니다. 기준 페이스는 추천할 때 측정 결과로 채우고, 같은 쪽 성공 여부가 없으면 전체 연속 성공 횟수로 판단합니다.

### 시뮬레이션으로 확인한 결과

백엔드 서버를 실제로 띄우고 앱과 같은 API 호출로 최대 60일을 수행했습니다. 가정: 초기 측정 2.5km × 3회(6:00/km), 매일 추천 미션을 모두 수행, 거리형 실패는 목표의 85%만 달림, 페이스형 실패는 거리는 채우고 기준보다 20초/km 느림.

| 시나리오 | 이전 | 변경 후 |
| --- | --- | --- |
| 목표 5km, 모두 성공 | 21일차 달성 | 11일차 달성 |
| 목표 5km, 장거리만 실패 | 미달성 (장거리 거리가 오히려 늘어남) | 미달성 (장거리 거리가 줄고 회복 러닝이 나옴) |
| 목표 5km, 페이스 미션만 실패 | 21일차 달성 (템포가 7:25/km까지 느려짐) | 16일차 달성 (템포는 6:30/km에서 멈춤) |
| 목표 4:00/km, 모두 성공 | 미달성 | 39일차 달성 |
| 목표 4:00/km, 장거리만 실패 | 미달성 | 미달성 (템포 4:05/km까지 향상) |
| 목표 4:00/km, 페이스 미션만 실패 | 미달성 (템포가 10:45/km까지 느려짐) | 미달성 (템포는 6:30/km에서 멈춤) |

### 함께 바꾼 파일

- `mission-logic.test.mjs`: 새 규칙에 맞게 기대값을 고치고 확인용 테스트를 추가했습니다 (41개 → 53개).
- `backend/server.test.mjs`: "첫 미션이 편안한 러닝"이라는 가정을 "첫 미션이 장거리"로 고쳤습니다. 서버 동작에는 영향이 없습니다.
- 앱 모듈의 미리보기용 복사본 `frontend/.../mission/MissionLogic.kt`는 아직 예전 규칙입니다. 앱에서 같은 규칙으로 미리보기를 하려면 맞춰야 합니다.

## 다른 담당과 맞출 것

미션 파일만으로는 아래 내용이 실제 앱에 반영되지 않습니다.

**1. 측정 최장 거리 전달 (백엔드·프런트) — 실력 반영에 필요**
- 백엔드 `summarizeAssessment`(`backend/runner-profile.mjs`) 응답에 3회 중 최장 거리를 추가합니다. 미션 로직은 이 값이 없으면 2km로 동작하므로, 추가 전에도 오류는 없습니다.
  ```js
  // complete일 때
  longestRunMeters = Math.max(...runs.map((run) => run.distanceMeters));
  // return { ..., baselinePaceSecondsPerKm, longestRunMeters }  (측정 중이면 null)
  ```
- `GET /assessment` 응답에도 같은 필드가 나가므로 백엔드 API 명세에 추가합니다.
- 프런트 측정 안내에 "2km 이상, 원하는 만큼 달려도 돼요. 길게 달린 만큼 미션이 그 거리에서 시작해요." 같은 문구를 넣으면 실력 있는 사용자가 더 높게 시작합니다.

**2. 초기 측정 2km (프런트·문서)**
- 백엔드 `minimumDistanceMeters: 2000`과 백엔드·루트 README는 PR #22에서 반영됐습니다. 미션 로직의 잠김 문구도 PR #22와 같은 "초기 체력 측정을 N번 더 완료하면…"을 씁니다.
- 프런트 화면 문구 "3km 자유 주행 시작", "첫 3km부터 시작해 볼까요?", "3km 자유 주행을 세 번 마치면…" 등을 2km로 변경. 자유 주행 제목 문자열(`"3km 자유 주행"`)은 시작 버튼, `TrackingService`, `RunTrackingModels` 기본값에서 함께 바꿉니다.
- 프런트 `RunResultScreen.kt`의 `meters < 3000` 판정과 "3km 미만으로 종료…", "3km 완주 조건…" 문구
- 요구사항 명세서 FR-01, UC-02와 화면 설계서 S-01의 3km 표기

**3. 백엔드 테스트 1줄 (반영 완료, 백엔드 담당 확인 필요)**
- `backend/server.test.mjs`의 "next recommendations differ…" 테스트는 편안한 러닝이 정확히 +250m 늘어나기를 기대했습니다. 한 번의 거리 상한 때문에 2km → 2.2km가 되므로, "늘어나되 +10% 이내"로 기대값을 바꿨습니다.

**4. 서버 목표 달성 여부 전달 (백엔드, 1줄)**
- PR #20으로 서버가 목표 ID별 달성 여부를 관리합니다. `backend/mission-service.mjs`의 `recommend`에서 미션 로직에 그 값을 넘기면 두 기준이 항상 같아집니다.
  ```js
  const recommendation = recommendMissions({
    assessment, goal, date, trainingState: ...,
    goalAchieved: goalProgress?.status === "achieved", // 추가
  });
  ```
- 넘기지 않아도 지금 테스트는 모두 통과합니다. 다만 목표를 바꿨다가 같은 값으로 되돌린 경우, 서버는 "달성 전"인데 미션 로직은 예전 달성 기록 때문에 도전 미션을 내지 않습니다.

**5. 백엔드 테스트 실행 환경**
- `FORCE_COLOR`가 켜진 터미널에서는 서버가 출력한 포트 번호에 색 코드가 붙어 모든 테스트가 `ERR_INVALID_URL`로 실패합니다. `FORCE_COLOR=0 node --test backend/server.test.mjs`로 실행하거나, 테스트가 포트를 읽을 때 색 코드를 제거하도록 고치는 것을 권합니다.

**6. 같은 날 미션 고정 (백엔드)**
- `recommend`할 때 그날 처음 사용한 훈련 상태를 날짜별로 저장(예: `mission_days(user_id, date, training)`)하고, 같은 날에는 그 상태로 `recommendMissions`를 호출합니다.
- 추천 응답의 각 미션에 수행 여부(`completed`)와 결과(`outcome`)를 넣으면, 앱이 끝낸 미션을 표시하고 다시 시작하지 않게 할 수 있습니다.

