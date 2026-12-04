import {Heading,Metrics,Tile,Icon} from "./ui";
import React, { useState, useEffect, useRef } from "react";
import { View, ScrollView, Pressable, StatusBar, Alert } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import * as Secure from "expo-secure-store";
import {
  T,
  Btn,
  Card,
  Input,
  Sheet,
  Bar,
  lime,
  ink,
  mist,
  muted,
  paper,
} from "./ui";
import {
  request,
  dashboard,
  read,
  write,
  km,
  clock,
  dayKey,
  goalText,
  pace,
} from "./api";
import Running from "./Running";
import RunPaceAnalysis from "./RunPaceAnalysis";
import Records, { stats, weekStart } from "./Records";
import { currentRun, startRun, pauseRun, watchRunCadence } from "./tracking";
import { measuredCadence, withSegmentCadence } from "./cadence-samples.mjs";
import { completePaceSegments } from "./pace-segments.mjs";
const tabs = ["홈", "미션", "기록", "마이"];
const icons = ["home", "mission", "records", "profile"];
const empty = { history: [], missions: [], assessment: { completedRuns: 0 } };
function Screen() {
  const [session, login] = useState(null),
    [register, signup] = useState(false),
    [email, mail] = useState(""),
    [password, pass] = useState(""),
    [passwordVisible, setPasswordVisible] = useState(false),
    [name, nick] = useState("");
  const [tab, go] = useState("홈"),
    [data, load] = useState(null),
    [error, err] = useState(""),
    [busy, wait] = useState(false),
    [modal, show] = useState(""),
    [selected, select] = useState(0);
  const [goalType, type] = useState("distance"),
    [value, input] = useState(""),
    [run, track] = useState(null),
    [result, finish] = useState(null),
    [record, detail] = useState(null),
    [queue, outbox] = useState([]);
  const gate = useRef(false),
    syncing = useRef(false);
  const [savedFocus, setSavedFocus] = useState(null);
  const focusUserId = session?.user.id;
  const missionFocus = savedFocus?.userId === focusUserId ? savedFocus?.text : null;
  useEffect(() => {
    if (!focusUserId) return;
    let active = true;
    read(`mission-focus:${focusUserId}`, null).then(text => {
      if (active) setSavedFocus({ userId: focusUserId, text });
    }).catch(() => {});
    return () => { active = false; };
  }, [focusUserId]);

  async function saveMissionFocus(text) {
    await write(`mission-focus:${focusUserId}`, text);
    setSavedFocus({ userId: focusUserId, text });
  }
  async function act(fn) {
    if (gate.current) return;
    gate.current = true;
    wait(true);
    err("");
    try {
      await fn();
    } catch (e) {
      err(e.message);
      Alert.alert("확인", e.message);
    } finally {
      gate.current = false;
      wait(false);
    }
  }
  async function refresh(s = session, onlyRunId) {
    if (!s || syncing.current) return;
    syncing.current = true;
    try {
      const d = await dashboard(s, onlyRunId);
      const local = await currentRun();
      if (local?.userId === s.user.id && local.suspended && local.mission?.id &&
          d.history.some(r => (r.missionId || r.missionResult?.missionId) === local.mission.id)) {
        await write("closed-attempt:" + s.user.id + ":" + local.id, local);
        await write("active-run", null);
        track(null);
      }
      load(d);
      err("");
    } catch (e) {
      err(e.message);
    } finally {
      outbox(await read("queue:" + s.user.id, []));
      syncing.current = false;
    }
  }
  useEffect(() => {
    Secure.getItemAsync("runner-session")
      .then((raw) => raw && login(JSON.parse(raw)))
      .catch((e) => err(e.message));
  }, []);
  useEffect(() => {
    if (!session) return;
    let live = true;
    const id = session.user.id;
    (async () => {
      const cached = await read("dashboard:" + id, null);
      if (live) load(cached);
      const r = await currentRun();
      const pending = await read("queue:" + id, []);
      const savedToQueue = r?.userId === id && !r.since && pending.some(item => item.clientRunId === r.id);
      if (live && savedToQueue) await write("active-run", null);
      if (live) track(r?.userId === id && !savedToQueue ? r : null);
      if (live) await refresh(session);
    })();
    return () => {
      live = false;
    };
  }, [session]);
  useEffect(() => {
    if (!run?.since) return;
    let live = true;
    const timer = setInterval(async () => {
      const r = await currentRun();
      if (live && r) track(r);
    }, 1000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [run?.since]);
  useEffect(() => {
    if (run?.since) return watchRunCadence(run.id, run.since);
  }, [run?.id, run?.since]);
  const hasPendingUploads = queue.some(item => !item.segmentUploadError);
  useEffect(() => {
    if (!session || !hasPendingUploads) return;
    const timer = setInterval(() => refresh(), 30000);
    return () => clearInterval(timer);
  }, [session, hasPendingUploads]);
  const d = data || empty,
    count = d.assessment.completedRuns,
    achieved = d.goalProgress?.status === "achieved",
    mission = d.missions[selected] || d.missions[0];
  function goals() {
    type(d.goal?.type || "distance");
    input(
      achieved
        ? ""
        : String(
            d.goal?.targetDistanceMeters ||
              d.goal?.targetPaceSecondsPerKm ||
              "",
          ),
    );
    show("러닝 목표 설정");
  }
  useEffect(() => {
    if (
      !session ||
      !data ||
      count < 3 ||
      (!achieved && d.goal) ||
      result ||
      run ||
      modal
    )
      return;
    let live = true;
    const key =
      "prompt:" +
      session.user.id +
      ":" +
      (achieved ? d.goalProgress.goalId : "first");
    read(key, false).then((seen) => {
      if (!seen && live) {
        goals();
        write(key, true);
      }
    });
    return () => {
      live = false;
    };
  }, [session, data, result, run, modal]);
  async function auth() {
    const body = { email: email.trim(), password };
    if (register) {
      if (!name.trim() || Array.from(password).length < 5)
        throw Error("이름과 5자 이상의 비밀번호를 입력해 주세요.");
      await request("/auth/register", null, body);
      await write("name:" + body.email.toLowerCase(), name.trim());
    }
    const s = await request("/auth/login", null, body);
    s.name =
      (await read("name:" + s.user.email, null)) || s.user.email.split("@")[0];
    await Secure.setItemAsync("runner-session", JSON.stringify(s));
    pass("");
    setPasswordVisible(false);
    login(s);
  }
  async function begin(kind, m, base) {
    const active = await currentRun();
    if (active && (!base || active.id !== base.id))
      throw Error("저장된 러닝을 먼저 이어 달려 주세요.");
    if (kind === "mission" && !base)
      await request("/missions/start", session.accessToken, {
        missionId: m.id,
      });
    const r = await startRun(session.user.id, kind, m, base);
    track(r);
    finish(null);
    show("");
    if (kind === "mission" && !base && missionFocus) await saveMissionFocus(null);
  }
  async function end() {
    const r = await pauseRun();
    if (!r) return;
    const distance = r.meters - r.baseMeters;
    const payload = {
      clientRunId: r.id,
      type: r.type,
      distanceMeters: Math.max(0, Math.round(distance)),
      movingSeconds: Math.max(1, Math.floor((r.elapsedMs - r.baseMs) / 1000)),
      finishedAt: new Date().toISOString(),
    };
    if (distance < 100) {
      await write("active-run", null);
      track(null);
      finish({ r, payload, tooShort: true });
      show("");
      return;
    }
    if (r.mission) payload.missionId = r.mission.id;
    const cadence = measuredCadence(r.cadenceSamples?.total, r.elapsedMs - r.baseMs);
    if (cadence) payload.cadence = cadence;
    const key = "queue:" + session.user.id;
    while (syncing.current)
      await new Promise((resolve) => setTimeout(resolve, 50));
    const q = await read(key, []);
    const paceSegments = withSegmentCadence(completePaceSegments(r.paceSegments), r.cadenceSamples);
    if (!q.some((x) => x.clientRunId === r.id)) {
      q.push(paceSegments.length ? { ...payload, paceSegments } : payload);
    }
    await write(key, q);
    outbox(q);
    await write("active-run", null);
    track(null);
    finish({ r, payload, paceSegments });
    show("");
    await refresh();
  }
  async function extend(r) {
    await begin("free", null, {
      ...r,
      userId: session.user.id,
      type: "free",
      mission: null,
      id: Date.now().toString(36) + "-free",
      baseMeters: r.meters,
      baseMs: r.elapsedMs,
      paceSegments: null,
      cadenceSamples: null,
    });
  }
  async function logout() {
    if (run) throw Error("진행 중인 러닝이 있어요.");
    await Secure.deleteItemAsync("runner-session");
    login(null);
    load(null);
    finish(null);
    go("홈");
    show("");
    err("");
    outbox([]);
  }
  const todaySuccess = d.history.find(
    (r) =>
      r.finishedAt &&
      dayKey(r.finishedAt) === dayKey() &&
      r.missionResult?.outcome === "success",
  );
  const actual =
    result && !result.tooShort &&
    d.history.find((r) => r.clientRunId === result.payload.clientRunId);
  const pendingResult = result && queue.find(item => item.clientRunId === result.payload.clientRunId);
  const week = d.history.filter(
    (r) => r.finishedAt && Date.parse(dayKey(r.finishedAt)) >= weekStart(),
  );
  const goalCard = (
    <Pressable disabled={count < 3} onPress={goals}>
      <Card color={ink}>
        <View style={{flexDirection:'row',alignItems:'center',gap:12}}>
          <Tile icon={count<3?'lock':'target'}/><View style={{flex:1,gap:2}}>
            <T size={10} color="#cbd1cd">나의 러닝 목표</T>
            <T color="white" size={16} bold>{count<3?'초기 체력 측정 후 설정':goalText(d.goal)}</T>
            <T size={11} bold color={lime}>{count<3?count+'/3회 완료':'거리 또는 페이스 목표'}</T>
          </View>{count>=3&&<T color="white" size={20}>›</T>}
        </View>
      </Card>
    </Pressable>
  );
  const button = (label, fn, light = false) => (
    <Btn light={light} disabled={busy} onPress={() => act(fn)}>
      {label}
    </Btn>
  );
  const metric = (r) => (
    <>
      <T size={28} bold>
        {km(r.distanceMeters)} km
      </T>
      <T>
        러닝 시간 {clock(r.movingSeconds)}　·　평균{" "}
        {pace(r.distanceMeters, r.movingSeconds)}
      </T>
    </>
  );
  const feedback = (r) => (
    <>
      <T bold>{r.outcome === "success" ? "미션 성공" : "미션 미달성"}</T>
      {r.failReason && (
        <T>
          {
            {
              distance_short: "목표 거리 미달",
              pace_too_slow: "목표 페이스 미달",
              both: "거리와 페이스 미달",
            }[r.failReason]
          }
        </T>
      )}
      <T>{r.feedback?.message}</T>
    </>
  );
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: paper }}>
      <StatusBar barStyle="dark-content" />
      {!session ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 22, paddingTop: 42, gap: 22 }}
        >
          <T bold color={muted}>
            RUNNING APP
          </T>
          <T size={30} bold>
            {register
              ? "회원가입하고\n기록을 남겨보세요"
              : "로그인하고\n러닝을 시작하세요"}
          </T>
          <Card>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Btn light={register} onPress={() => signup(false)}>
                로그인
              </Btn>
              <Btn light={!register} onPress={() => signup(true)}>
                회원가입
              </Btn>
            </View>
            {register && (
              <Input placeholder="이름" value={name} onChangeText={nick} />
            )}
            <Input
              autoCapitalize="none"
              keyboardType="email-address"
              placeholder="이메일"
              value={email}
              onChangeText={mail}
            />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Input secureTextEntry={!passwordVisible} placeholder="비밀번호" value={password} onChangeText={pass} />
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={passwordVisible ? "비밀번호 숨기기" : "비밀번호 표시"}
                onPress={() => setPasswordVisible(v => !v)} style={{ padding: 10 }}>
                <T>{passwordVisible ? "숨김" : "표시"}</T>
              </Pressable>
            </View>
            {register && <T color={muted}>5자 이상</T>}
            {button(register ? "회원가입 완료" : "로그인", auth)}
          </Card>
        </ScrollView>
      ) : run && !run.suspended ? (
        <Running
          run={run}
          pause={() =>
            act(async () =>
              track(
                run.since
                  ? await pauseRun()
                  : await startRun(session.user.id, run.type, run.mission, run),
              ),
            )
          }
          finish={() => show("러닝 종료")}
        />
      ) : result ? (
        <ScrollView contentContainerStyle={{ padding: 20, gap: 18 }}>
          <T size={28} bold>
            러닝을 마쳤어요
          </T>
          {!result.tooShort && <Card color={mist}>{metric(result.payload)}</Card>}
          {actual?.missionResult && (
            <Card>{feedback(actual.missionResult)}</Card>
          )}
          {!result.tooShort && (
            <RunPaceAnalysis
              key={result.payload.clientRunId}
              runId={actual?.id}
              token={session.accessToken}
              localSegments={result.paceSegments}
              localCadence={result.payload.cadence}
              onApplyFocus={saveMissionFocus}
              pending={Boolean(!pendingResult?.segmentUploadError && (!actual || pendingResult?.serverRunId))}
            />
          )}
          {actual?.missionResult?.feedback?.nextHint && <T>{actual.missionResult.feedback.nextHint}</T>}
          {!result.tooShort && result.payload.type === "assessment" && (
            <T>
              {result.payload.distanceMeters >= 2000
                ? "2km 완주 조건을 충족했어요."
                : "2km 미만으로 기록만 저장했어요."}
              　{count}/3회
            </T>
          )}
          <T>{result.tooShort ? "100m 미만이라 기록이 저장되지 않았어요." :
            actual || pendingResult?.serverRunId ? "서버 저장 완료" : "기기에 저장됨 · 전송 대기"}</T>
          {pendingResult?.serverRunId && (
            <T>{pendingResult.segmentUploadError
              ? "구간 데이터 전송 실패 · 기기에 보관됨"
              : "구간 데이터 전송 대기 중"}</T>
          )}
          {pendingResult && !pendingResult.segmentUploadError && (
            <>
              {!!error && <T>{error}</T>}
              {button("전송 다시 시도", () => refresh(session, result.payload.clientRunId), true)}
            </>
          )}
          {((result.payload.type === "assessment" &&
            result.payload.distanceMeters >= 2000) ||
            actual?.missionResult?.outcome === "success") &&
            button("자율 주행 이어 달리기", () => extend(result.r))}
          <Btn
            onPress={() => {
              finish(null);
              go("홈");
            }}
          >
            확인
          </Btn>
        </ScrollView>
      ) : (
        <>
          <ScrollView
            key={tab}
            contentContainerStyle={{ padding: 20, gap: 16 }}
          >
            <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
              <View style={{gap:3,flex:1}}>
                <T size={12} color={muted}>{['러닝을 시작해요','내 페이스에 꼭 맞는','조금씩, 분명하게','내 러닝을 한눈에'][tabs.indexOf(tab)]}</T>
                <T size={25} bold>{[session.name+'님, 오늘도 가볍게','러닝 미션','나의 성장 기록','마이 페이지'][tabs.indexOf(tab)]}</T>
              </View>
              <Pressable accessibilityLabel="알림" onPress={()=>show('알림')} style={{width:42,height:42,borderRadius:21,backgroundColor:'white',alignItems:'center',justifyContent:'center'}}><Icon name="bell"/></Pressable>
            </View>
            {error && (
              <Card>
                <T>{error}</T>
                {button("다시 시도", refresh.bind(null, session), true)}
              </Card>
            )}
            {!data ? (
              <T>러닝 정보를 불러오는 중이에요.</T>
            ) : tab === "홈" ? (
              <>
                <Card color={lime}>
                  {run?.suspended ? (
                    <>
                      <T size={12} color={muted}>오늘의 맞춤 미션</T>
                      <T size={22} bold>
                        {run.mission.title}
                      </T>
                      <T>
                        {km(run.meters)} km /{" "}
                        {km(run.mission.targetDistanceMeters)} km
                      </T>
                      <Bar
                        ratio={run.meters / run.mission.targetDistanceMeters}
                      />
                      {button("저장한 미션 이어 달리기", () =>
                        begin("mission", run.mission, run),
                      )}
                    </>
                  ) : count < 3 ? (
                    <>
                      <View style={{flexDirection:"row",justifyContent:"space-between"}}><T size={11} bold>초기 체력 측정 중</T><T size={13} bold>{count} / 3</T></View>
                      <T size={23} bold>
                        {count
                          ? "초기 측정을 이어가요"
                          : "첫 2km부터 시작해 볼까요?"}
                      </T>
                      <T>2km 자유 주행을 세 번 마치면 맞춤 미션이 열려요.</T>
                      <Bar ratio={count / 3} /><View style={{flexDirection:"row",justifyContent:"space-between"}}>{[1,2,3].map(i=><T key={i} size={11}>{i<=count?"✓":"○"}　{i}회</T>)}</View>
                      {button("▷　2km 자유 주행 시작", () => begin("assessment"))}<T size={11} style={{textAlign:"center"}}>걷거나 쉬어도 괜찮아요. 나의 페이스 그대로 기록해요.</T>
                    </>
                  ) : !d.goal || achieved ? (
                    <>
                      <T>
                        {achieved ? "러닝 목표 달성" : "초기 체력 측정 완료"}
                      </T>
                      <T size={22} bold>
                        어떤 목표로 달릴까요?
                      </T>
                      <Btn onPress={goals}>러닝 목표 설정</Btn>
                    </>
                  ) : (
                    <>
                      <T size={12} color={muted}>오늘의 맞춤 미션</T>
                      <T size={23} bold>
                        오늘은 어떻게 달려볼까요?
                      </T>
                      <Btn onPress={() => go("미션")}>미션 선택하기</Btn>
                      <T size={12} style={{ textAlign: "center" }}>
                        오늘 컨디션에 맞는 미션을 골라보세요.
                      </T>
                    </>
                  )}
                </Card>
                {todaySuccess &&
                  !run &&
                  button("자율 주행 시작", () =>
                    extend({
                      meters: todaySuccess.distanceMeters,
                      elapsedMs: todaySuccess.movingSeconds * 1000,
                      segments: [],
                    }),
                  )}
                {count >= 3 && d.goal && goalCard}
                <Heading label="이번 주" title="차곡차곡 쌓인 러닝" action="자세히 ›" onPress={()=>go('기록')}/>
                <Card><Metrics items={[[km(stats(week).m)+' km','총 거리'],[week.length+'회','러닝 횟수'],[pace(stats(week).m,stats(week).s),'평균 페이스']]}/>
                  {!week.length&&<T size={12} color={muted}>첫 러닝을 마치면 주간 기록이 쌓여요.</T>}
                </Card>
                {count<3&&<><Heading label="맞춤 미션" title="나를 위한 다음 러닝"/><Btn light onPress={()=>go('미션')}>아직 미션이 잠겨 있어요　›</Btn></>}
              </>
            ) : tab === "미션" ? (
              <>
                {count < 3 ? (
                  <>
                  <Card color={mist}>
                    <T bold>초기 측정 {3 - count}회 남음</T>
                    <T size={21} bold>맞춤 미션을 준비하고 있어요</T>
                    <T>남은 초기 측정을 완료하면 첫 미션을 알려드려요.</T>
                    {button("2km 측정 시작하기", () => begin("assessment"))}
                  </Card>
                  <T size={21} bold>이런 미션을 만나게 돼요</T>
                  {[["거리 적응 러닝","편안한 페이스로 거리를 늘려요"],["페이스 인터벌","빠르게, 천천히 리듬을 익혀요"],["지구력 러닝","멈추지 않고 달리는 힘을 길러요"]].map(([title,description])=><Card key={title}><T bold>{title}</T><T color={muted}>{description}</T></Card>)}
                  </>
                ) : !d.goal || achieved ? (
                  <Btn onPress={goals}>러닝 목표 설정</Btn>
                ) : (
                  <>
                    {d.missions.map((m, i) => (
                      <Pressable
                        key={m.id}
                        onPress={() => select(i)}
                        style={{
                          padding: 16,
                          borderWidth: selected === i ? 2 : 1,
                          borderColor: ink,
                          borderRadius: 16,
                          backgroundColor: selected === i ? mist : "white",
                        }}
                      >
                        <T bold={selected === i}>
                          {selected === i ? "✓　" : "○　"}
                          {m.title}
                        </T>
                      </Pressable>
                    ))}
                    {mission && (
                      <Card color={mist}>
                        <View style={{alignSelf:"center",width:96,height:96,borderRadius:48,borderWidth:1,borderStyle:"dashed",borderColor:muted,alignItems:"center",justifyContent:"center"}}><Tile icon="target"/></View>
                        <T size={11} bold style={{textAlign:"center"}}>오늘의 미션</T>
                        <T bold size={22}>
                          {mission.title}
                        </T>
                        <T>{mission.description}</T>
                        {missionFocus && (
                          <View style={{ backgroundColor: "white", borderRadius: 12, padding: 12, gap: 6 }}>
                            <T bold>이번에 신경 쓸 점</T>
                            <T>{missionFocus}</T>
                            {button("조언 제거", () => saveMissionFocus(null), true)}
                          </View>
                        )}
                        {button("이 훈련을 미션으로 시작", () =>
                          begin("mission", mission),
                        )}
                      </Card>
                    )}
                  </>
                )}
              </>
            ) : tab === "기록" ? (
              <Records
                history={d.history}
                token={session.accessToken}
                refreshKey={d.sync}
                onApplyFocus={saveMissionFocus}
                open={(r) => {
                  detail(r);
                  show("러닝 기록 상세");
                }}
              />
            ) : (
              <>
                <View style={{flexDirection:"row",gap:12,alignItems:"center"}}><Tile icon="profile"/><View><T size={19} bold>{session.name}</T><T size={11} color={muted}>{session.user.email}</T></View></View>
                {goalCard}
                <Metrics items={[[d.history.length+"회","총 러닝"],[km(stats(d.history).m),"누적 km"],[pace(stats(d.history).m,stats(d.history).s),"평균 페이스"]]}/>
                {[
                  "알림 설정",
                  "오프라인 기록 및 동기화",
                  "앱 설정",
                  "도움말 및 문의",
                  "로그아웃",
                ].map((x) => (
                  <Pressable key={x} onPress={()=>show(x)} style={{borderTopWidth:1,borderColor:"#e0e5de",minHeight:48,flexDirection:"row",alignItems:"center",justifyContent:"space-between"}}><T>{x}</T><T color={muted}>›</T></Pressable>
                ))}
              </>
            )}
          </ScrollView>
          <View style={{ flexDirection: "row", backgroundColor: "white" }}>
            {tabs.map((x, i) => (
              <Pressable
                key={x}
                onPress={() => go(x)}
                style={{
                  flex: 1,
                  alignItems: "center",
                  paddingBottom: 8, gap: 4,
                }}
              >
                <View style={{width:26,height:3,marginBottom:4,backgroundColor:tab===x?lime:"transparent"}}/><Icon name={icons[i]} color={tab===x?ink:muted}/>
                <T size={11} bold={tab===x} color={tab===x?ink:muted}>{x}</T>
              </Pressable>
            ))}
          </View>
        </>
      )}
      {!!modal && (
        <Sheet title={modal} close={() => show("")}>
          {modal === "러닝 목표 설정" ? (
            <>
              {["distance", "pace"].map((x) => (
                <Btn
                  key={x}
                  light={x !== goalType}
                  onPress={() => {
                    type(x);
                    input("");
                  }}
                >
                  {x === "distance" ? "거리 목표" : "페이스 목표"}
                </Btn>
              ))}
              <Input
                keyboardType="number-pad"
                value={value}
                onChangeText={input}
                placeholder={
                  goalType === "distance"
                    ? "목표 거리 (m)"
                    : "목표 페이스 (초/km)"
                }
              />
              {button("저장", async () => {
                const n = Number(value);
                if (!Number.isSafeInteger(n) || n <= 0)
                  throw Error("양수를 입력해 주세요.");
                const field =
                  goalType === "distance"
                    ? "targetDistanceMeters"
                    : "targetPaceSecondsPerKm";
                if (achieved && d.goal?.[field] === n)
                  throw Error("새로운 목표를 입력해 주세요.");
                await request(
                  "/goals/active",
                  session.accessToken,
                  { type: goalType, [field]: n },
                  "PUT",
                );
                await refresh();
                show("");
              })}
            </>
          ) : modal === "러닝 종료" ? (
            <>
              <T>지금까지의 러닝을 마치고 기록을 서버에 저장해요.</T>
              {button("여기까지 달리기", end)}
              {run?.type === "mission" && (
                <>
                  <T>나중에 이어 달리려면 진행 상태를 기기에 저장해요.</T>
                  {button("종료하고 저장하기", async () => {
                    track(await pauseRun(true));
                    show("");
                    go("홈");
                  }, true)}
                </>
              )}
            </>
          ) : modal === "로그아웃" ? (
            button("로그아웃", logout)
          ) : modal === "러닝 기록 상세" && record ? (
            <>
              {metric(record)}
              {record.missionResult && feedback(record.missionResult)}
              <RunPaceAnalysis key={record.id} runId={record.id} token={session.accessToken} localCadence={record.cadence} onApplyFocus={saveMissionFocus} />
              {record.missionResult?.feedback?.nextHint && <T>{record.missionResult.feedback.nextHint}</T>}
            </>
          ) : modal === "오프라인 기록 및 동기화" ? (
            <>
              <T>
                마지막 동기화 ·{" "}
                {d.sync ? new Date(d.sync).toLocaleString() : "—"}
              </T>
              <T>전송 대기 {queue.filter(item => !item.segmentUploadError).length}건</T>
              {queue.map((r) => (
                <T key={r.clientRunId}>
                  {km(r.distanceMeters)} km · {clock(r.movingSeconds)}
                  {r.segmentUploadError ? " · 구간 전송 실패 · 기기에 보관됨" :
                    r.serverRunId ? " · 구간 전송 대기" : ""}
                </T>
              ))}
              {button("다시 동기화", () => refresh())}
            </>
          ) : null}
        </Sheet>
      )}
    </SafeAreaView>
  );
}
export default function App() {
  return (
    <SafeAreaProvider>
      <Screen />
    </SafeAreaProvider>
  );
}
