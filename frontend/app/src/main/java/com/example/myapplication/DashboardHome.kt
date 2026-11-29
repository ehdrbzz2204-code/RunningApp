package com.example.myapplication

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.*

@Composable internal fun HomeContent(
    data: RunnerData, start: () -> Unit, records: () -> Unit, missions: () -> Unit, setGoal: () -> Unit, startFreeRun: (() -> Unit)?,
    savedMission: SavedMissionRun?, resumeMission: () -> Unit
) {
    val recommendation=data.missions.firstOrNull()
    val shape = RoundedCornerShape(24.dp)
    if (data.completed >= 3) {
        val goal = data.goal
        if (savedMission != null) {
            SavedMissionHomeCard(savedMission, resumeMission)
        } else CardBox(Lime) {
            if (data.achievedGoalId != null) {
                HomeHeading("러닝 목표 달성", "다음 목표를 정해볼까요?")
                Action("새 러닝 목표 설정", setGoal)
            } else if (goal == null) {
                HomeHeading("초기 체력 측정 완료", "어떤 목표로 달릴까요?")
                Label("목표를 정하면 내 페이스에 맞는 미션을 추천해요.", 13)
                Action("러닝 목표 설정", setGoal)
            } else {
                HomeHeading("오늘의 맞춤 미션", "오늘은 어떻게 달려볼까요?")
                Label("현재 목표 · " + goalSummary(goal), 13)
                Action("미션 선택하기", missions)
                Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                    Label("오늘 컨디션에 맞는 미션을 골라보세요.", 12)
                }
            }
        }
        if (startFreeRun != null) CardBox {
            HomeHeading("오늘의 미션 성공", "조금 더 달려볼까요?")
            Action("자율 주행 시작", startFreeRun)
        }
    } else Box(Modifier.fillMaxWidth().shadow(8.dp, shape, spotColor = Lime).clip(shape).background(Lime)) {
        Canvas(Modifier.matchParentSize()) {
            drawCircle(Color.White.copy(alpha = .13f), 84.dp.toPx(), Offset(size.width, 0f))
            drawCircle(Color.White.copy(alpha = .10f), 55.dp.toPx(), Offset(size.width, 0f))
        }
        Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.background(Ink.copy(alpha=.07f),CircleShape).padding(horizontal=9.dp,vertical=4.dp)){Label(if(data.completed>=3)"초기 측정 완료" else "초기 체력 측정 중",11,true)}
                Label("${data.completed} / 3",13,true)
            }
            Spacer(Modifier.height(3.dp))
            Column(verticalArrangement=Arrangement.spacedBy(3.dp)){
                Text(when(data.completed){0->"첫 2km부터 시작해 볼까요?";3->"오늘도 가볍게 달려요";else->"초기 측정을 이어가요"},fontSize=23.sp,fontWeight=FontWeight.ExtraBold,color=Ink,letterSpacing=(-.8).sp)
                Label(if(data.completed==3)"체력 측정을 완료했어요." else "2km 자유 주행을 세 번 마치면 맞춤 미션이 열려요.",13)
            }
            Column(verticalArrangement=Arrangement.spacedBy(7.dp)){
                Box(Modifier.fillMaxWidth().height(5.dp).background(Ink.copy(alpha=.13f),CircleShape)){
                    Spacer(Modifier.fillMaxWidth(data.completed / 3f).fillMaxHeight().background(Ink,CircleShape))
                    
                }
                Row(Modifier.fillMaxWidth(),horizontalArrangement=Arrangement.SpaceBetween){
                    (1..3).forEach { n -> Row(verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(4.dp)){
                        Box(Modifier.size(16.dp).background(Color.Transparent,CircleShape).border(1.dp,Ink.copy(alpha=.25f),CircleShape),contentAlignment=Alignment.Center){Label(if(n<=data.completed)"✓" else n.toString(),10,true,Ink)}
                        Label("${n}회",11)
                    } }
                }
            }
            Button(start, Modifier.fillMaxWidth().heightIn(min=50.dp),shape=RoundedCornerShape(15.dp),colors=ButtonDefaults.buttonColors(containerColor=Ink)){
                Box(Modifier.size(21.dp).background(Lime,CircleShape),contentAlignment=Alignment.Center){Label("▷",13,true)}
                Spacer(Modifier.width(8.dp));Label("2km 자유 주행 시작",15,true,Color.White)
            }
            Box(Modifier.fillMaxWidth(),contentAlignment=Alignment.Center){Label("걷거나 쉬어도 괜찮아요. 나의 페이스 그대로 기록해요.",11)}
        }
    }
    data.goal?.takeIf { data.completed < 3 }?.let { goal ->
        CardBox {
            HomeHeading("현재 러닝 목표", goalSummary(goal))
        }
    }
    Spacer(Modifier.height(1.dp))
    Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.Bottom,horizontalArrangement=Arrangement.SpaceBetween){
        HomeHeading("이번 주","차곡차곡 쌓인 러닝")
        TextButton(records){Label("자세히 ›",12,false,Muted)}
    }
    CardBox {
        Row(Modifier.fillMaxWidth(),verticalAlignment=Alignment.CenterVertically){
            listOf(Triple(km(data.week.getInt("totalDistanceMeters")),"km","총 거리"),Triple(data.week.getInt("runCount").toString(),"회","러닝 횟수"),Triple(PaceCalculator.formatPace(data.week.optInt("averagePaceSecondsPerKm")).substringBefore(" /km"),"/km","평균 페이스")).forEachIndexed { i,(value,unit,title) ->
                if(i>0) Spacer(Modifier.width(1.dp).height(26.dp).background(Mist))
                Column(Modifier.weight(1f),horizontalAlignment=Alignment.CenterHorizontally){
                    Row(verticalAlignment=Alignment.Bottom){Label(value,19,true);Label(" $unit",10,false,Muted)}
                    Label(title,11,false,Muted)
                }
            }
        }
        if(data.week.getInt("runCount")==0) Label("첫 러닝을 마치면 주간 기록이 쌓여요.",12,false,Muted)
    }
    Spacer(Modifier.height(1.dp))
    if (data.completed >= 3) return
    HomeHeading("맞춤 미션","나를 위한 다음 러닝")
    Row(Modifier.fillMaxWidth().clip(RoundedCornerShape(17.dp)).background(Color(0xfff0f3ef)).clickable(onClick=missions).padding(15.dp),
        verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(11.dp)){
        Box(Modifier.size(39.dp).background(Color.White,RoundedCornerShape(12.dp)),contentAlignment=Alignment.Center){
            if(recommendation!=null) Glyph("미션") else Canvas(Modifier.size(20.dp)){
                val u=size.width/20
                drawArc(Ink,180f,180f,false,Offset(6*u,2*u),Size(8*u,12*u),style=Stroke(1.4f*u))
                drawRoundRect(Ink,Offset(4*u,8*u),Size(12*u,10*u),androidx.compose.ui.geometry.CornerRadius(2*u),style=Stroke(1.4f*u))
                drawLine(Ink,Offset(10*u,11*u),Offset(10*u,14*u),1.4f*u)
            }
        }
        Column(Modifier.weight(1f)){Label(recommendation?.title ?: if(data.completed==3)"러닝 목표 설정하기" else "아직 미션이 잠겨 있어요",14,true);Label(recommendation?.description ?: if(data.completed==3)"목표를 정하면 추천 훈련을 확인할 수 있어요" else "체력 측정을 완료하면 맞춤 미션이 열려요",12,false,Muted)}
        Label("›",22)
    }
}




@Composable
internal fun SavedMissionHomeCard(saved: SavedMissionRun, resume: () -> Unit) {
    val meters = saved.run.distanceMeters
    val target = org.json.JSONObject(saved.details).optInt("targetDistanceMeters")
    CardBox(Lime) {
        HomeHeading("오늘의 맞춤 미션", saved.run.title)
        Label("지금까지 달린 거리", 12)
        val distance = String.format(java.util.Locale.ROOT, "%.2f km", meters / 1000)
        if (target > 0) {
            Label("$distance / ${km(target)} km", 19, true)
            LinearProgressIndicator(
                progress = { (meters / target).coerceIn(0.0, 1.0).toFloat() },
                modifier = Modifier.fillMaxWidth(),
                color = Ink,
                trackColor = Ink.copy(alpha = .15f),
                drawStopIndicator = {},
            )
        } else {
            Label(distance, 19, true)
        }
        Action("저장한 미션 이어 달리기", resume)
    }
}
