import React, { useEffect, useRef } from "react";
import { View, Pressable } from "react-native";
import { WebView } from "react-native-webview";
import { Icon, T, Card, Bar, lime, paper } from "./ui";
import { km, clock, pace } from "./api";
import { elapsed } from "./tracking";
const html =
  '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"><style>html,body,#map{height:100%;margin:0}</style><div id="map"></div><script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script><script>const map=L.map("map",{zoomControl:false}).setView([37.5665,126.978],15);L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap contributors"}).addTo(map);let first=true,layer=L.layerGroup().addTo(map),position;window.paint=function(lines){layer.clearLayers();for(const line of lines){if(!line.length)continue;L.polyline(line,{color:"#759d05",weight:5}).addTo(layer);position=line[line.length-1]}if(position){L.circleMarker(position,{radius:6,color:"white",fillColor:"#669817",fillOpacity:1}).addTo(layer);if(first){map.setView(position,17);first=false}}};window.centerRun=function(){if(position)map.panTo(position)};window.ReactNativeWebView.postMessage("ready")</script>';
function RoundControl({label, icon, onPress, color = "white"}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({pressed}) => ({
        width: 48, height: 48, borderRadius: 24, backgroundColor: color,
        alignItems: "center", justifyContent: "center", opacity: pressed ? 0.75 : 1,
      })}>
      <Icon name={icon} size={19}/>
    </Pressable>
  );
}

export default function Running({ run, pause, stop, finish }) {
  const map = useRef(null);
  const lines = run.segments.map((segment) =>
    segment.map((p) => [p.latitude, p.longitude]),
  );
  function paint() {
    map.current?.injectJavaScript(
      "window.paint?.(" + JSON.stringify(lines) + ");true;",
    );
  }
  useEffect(paint, [run]);
  const seconds = Math.floor(elapsed(run) / 1000);
  return (
    <View style={{ flex: 1, backgroundColor: paper }}>
      <View style={{ flex: 1 }}>
        <WebView
          ref={map}
          source={{ html }}
          originWhitelist={["*"]}
          onMessage={paint}
        />
        <View
          style={{
            position: "absolute",
            left: 14,
            right: 14,
            top: 12,
            flexDirection: "row",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <RoundControl label="러닝 종료" icon="close" onPress={finish} />
          <T bold>
            {run.mission?.title ||
              (run.type === "assessment" ? "2km 체력 측정" : "자율 주행")}
          </T>
          <RoundControl label="내 위치로 이동" icon="mission"
            onPress={() =>
              map.current?.injectJavaScript("window.centerRun?.();true;")
            }
          />
        </View>
      </View>
      <Card>
        {run.mission && (
          <>
            <T>{run.mission.title}</T>
            <Bar ratio={run.meters / run.mission.targetDistanceMeters} />
          </>
        )}
        <T style={{ textAlign: "center" }}>
          {!run.since ? "일시정지" : run.last ? "● GPS 측정 중" : "GPS 연결 중"}
        </T>
        <T size={38} bold style={{ textAlign: "center" }}>
          {km(run.meters)} km
        </T>
        <T style={{ textAlign: "center" }}>
          현재 페이스 {run.since && run.currentPaceSeconds && Date.now() - run.lastTime < 15000
            ? clock(run.currentPaceSeconds) + " /km" : "— /km"}
        </T>
        <T style={{ textAlign: "center" }}>
          러닝 시간 {clock(seconds)}　 평균 {pace(run.meters, seconds)}
        </T>
        <View
          style={{
            flexDirection: "row",
            justifyContent: "center",
            alignItems: "center",
            height: 76,
          }}
        >
          <View style={{ position: "absolute", left: "16%" }}>
            <RoundControl label={run.type === "mission" ? "미션 중단" : "러닝 종료"} icon="stop" color="#ecefeb" onPress={stop} />
          </View>
          <Pressable
            accessibilityLabel={run.since ? "일시정지" : "계속 달리기"}
            onPress={pause}
            style={{
              backgroundColor: lime,
              width: 64,
              height: 64,
              borderRadius: 32,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Icon name={run.since ? "pause" : "play"} size={24}/>
          </Pressable>
        </View>
      </Card>
    </View>
  );
}
