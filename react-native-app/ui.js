import React from "react";
import {
  View,
  Text,
  Pressable,
  Image,
  TextInput,
  Modal,
  ScrollView,
} from "react-native";
export const ink = "#14231f",
  lime = "#cefa39",
  paper = "#fafbf8",
  mist = "#eff3e6",
  muted = "#64716a";
export function T({ children, size = 14, bold, color = ink, style }) {
  return (
    <Text
      style={[
        { fontSize: size, lineHeight: size + 6, includeFontPadding: false, color, fontWeight: bold ? "700" : "400" },
        style,
      ]}
    >
      {children}
    </Text>
  );
}
export function Card({ children, color = "white" }) {
  return (
    <View
      style={{
        backgroundColor: color,
        padding: 18,
        borderRadius: 22,
        gap: 10,
        borderWidth: 1,
        borderColor: "#15251f10",
      }}
    >
      {children}
    </View>
  );
}
export function Btn({ children, onPress, light = false, disabled = false }) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        backgroundColor: light ? mist : ink,
        minHeight: 48,
        borderRadius: 15,
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 14,
        opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
      })}
    >
      <T bold color={light ? ink : "white"}>
        {children}
      </T>
    </Pressable>
  );
}
export function Input(props) {
  return (
    <TextInput
      placeholderTextColor={muted}
      {...props}
      style={{
        borderWidth: 1,
        borderColor: "#b9c3ba",
        borderRadius: 12,
        padding: 13,
        color: ink,
        backgroundColor: "white",
      }}
    />
  );
}
export function Sheet({ title, children, close }) {
  return (
    <Modal transparent animationType="fade" onRequestClose={close}>
      <View
        style={{
          flex: 1,
          backgroundColor: "#0006",
          justifyContent: "center",
          padding: 20,
        }}
      >
        <View
          style={{
            backgroundColor: paper,
            borderRadius: 24,
            padding: 20,
            maxHeight: "85%",
          }}
        >
          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 14 }}
          >
            <View
              style={{
                width: 36,
                height: 5,
                borderRadius: 4,
                backgroundColor: lime,
              }}
            />
            <T size={21} bold>
              {title}
            </T>
            {children}
            <Btn light onPress={close}>
              닫기
            </Btn>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
export function Bar({ ratio }) {
  return (
    <View style={{ height: 5, borderRadius: 4, backgroundColor: "#15251f20" }}>
      <View
        style={{
          backgroundColor: ink,
          height: 5,
          borderRadius: 4,
          width: Math.min(100, Math.max(0, ratio * 100)) + "%",
        }}
      />
    </View>
  );
}

export function Heading({label,title,action,onPress}){
  return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between'}}>
    <View style={{flex:1,gap:3}}><T size={12} color={muted}>{label}</T><T size={21} bold>{title}</T></View>
    {action && <Pressable accessibilityRole="button" onPress={onPress} style={{padding:10}}><T size={12} color={muted}>{action}</T></Pressable>}
  </View>;
}
export function Metrics({items}){
  return <View style={{flexDirection:'row',alignItems:'center'}}>{items.map(([value,label],i)=><View key={label} style={{flex:1,alignItems:'center',borderLeftWidth:i?1:0,borderColor:mist,gap:4}}><T size={17} bold>{value}</T><T size={11} color={muted}>{label}</T></View>)}</View>;
}
export function Tile({icon}){
  return <View style={{width:42,height:42,borderRadius:13,backgroundColor:lime,alignItems:'center',justifyContent:'center'}}><Icon name={icon}/></View>
}
const icons = {
  bell: require('./assets/icons/bell.png'),
  close: require('./assets/icons/close.png'),
  home: require('./assets/icons/home.png'),
  lock: require('./assets/icons/lock.png'),
  mission: require('./assets/icons/mission.png'),
  pause: require('./assets/icons/pause.png'),
  play: require('./assets/icons/play.png'),
  profile: require('./assets/icons/profile.png'),
  records: require('./assets/icons/records.png'),
  stop: require('./assets/icons/stop.png'),
  target: require('./assets/icons/target.png'),
};
export function Icon({name, size = 22, color = ink}) {
  return <Image accessible={false} source={icons[name]} style={{width:size, height:size, tintColor:color}}/>;
}
