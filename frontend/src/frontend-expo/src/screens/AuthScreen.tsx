import React, { useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

interface AuthScreenProps {
  isLoading?: boolean;
  errorMessage?: string | null;
  onSubmit: (isRegister: boolean, email: string, password: string) => void;
  onClearError?: () => void;
}

export function AuthScreen({
  isLoading = false,
  errorMessage = null,
  onSubmit,
  onClearError,
}: AuthScreenProps) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordVisible, setPasswordVisible] = useState(false);

  const switchMode = (nextRegister: boolean) => {
    setIsRegister(nextRegister);
    onClearError?.();
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.badge}>
        <Text style={styles.badgeText}>RUNNING APP</Text>
      </View>

      <View style={styles.heading}>
        <Text style={styles.caption}>
          {isRegister ? "새 러너 계정 만들기" : "다시 만나서 반가워요"}
        </Text>
        <Text style={styles.title}>
          {isRegister ? "회원가입하고\n기록을 남겨보세요" : "로그인하고\n러닝을 시작해요"}
        </Text>
      </View>

      <View style={styles.card}>
        <View style={styles.modeSwitch}>
          {[
            { registerMode: false, label: "로그인" },
            { registerMode: true, label: "회원가입" },
          ].map(({ registerMode, label }) => {
            const selected = isRegister === registerMode;
            return (
              <TouchableOpacity
                key={label}
                style={[styles.modeBtn, selected && styles.modeBtnSelected]}
                disabled={isLoading}
                onPress={() => switchMode(registerMode)}
              >
                <Text style={[styles.modeBtnText, selected && styles.modeBtnTextSelected]}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>이메일</Text>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              if (errorMessage) onClearError?.();
            }}
            editable={!isLoading}
            placeholder="runner@example.test"
            placeholderTextColor="rgba(100, 113, 106, 0.7)"
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>

        <View style={styles.field}>
          <Text style={styles.label}>비밀번호</Text>
          <View style={styles.passwordWrap}>
            <TextInput
              style={[styles.input, styles.passwordInput]}
              value={password}
              onChangeText={(value) => {
                setPassword(value);
                if (errorMessage) onClearError?.();
              }}
              editable={!isLoading}
              placeholder="비밀번호 입력"
              placeholderTextColor="rgba(100, 113, 106, 0.7)"
              secureTextEntry={!passwordVisible}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity
              style={styles.toggleBtn}
              disabled={isLoading}
              onPress={() => setPasswordVisible((prev) => !prev)}
            >
              <Text style={styles.toggleText}>{passwordVisible ? "숨김" : "표시"}</Text>
            </TouchableOpacity>
          </View>
        </View>

        <Text style={styles.helper}>
          {isRegister
            ? "비밀번호는 15~128자(공백 포함)로 입력해 주세요."
            : "가입한 이메일과 비밀번호로 로그인합니다."}
        </Text>

        {errorMessage ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        {isLoading ? (
          <View style={styles.loadingBtn}>
            <ActivityIndicator size="small" color="#cefa39" />
          </View>
        ) : (
          <TouchableOpacity
            style={styles.submitBtn}
            onPress={() => onSubmit(isRegister, email, password)}
          >
            <Text style={styles.submitText}>
              {isRegister ? "회원가입 완료" : "로그인하기"}
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.footer}>
        <Text style={styles.footerText}>
          {isRegister ? "이미 계정이 있나요? " : "아직 계정이 없나요? "}
        </Text>
        <TouchableOpacity disabled={isLoading} onPress={() => switchMode(!isRegister)}>
          <Text style={styles.footerLink}>{isRegister ? "로그인" : "회원가입"}</Text>
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fafbf8" },
  content: { padding: 20, paddingTop: 32, gap: 18 },
  badge: {
    alignSelf: "flex-start",
    backgroundColor: "#cefa39",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { fontSize: 11, fontWeight: "700", color: "#14231f" },
  heading: { gap: 4 },
  caption: { fontSize: 11, fontWeight: "700", color: "#64716a" },
  title: {
    fontSize: 25,
    lineHeight: 31,
    fontWeight: "800",
    color: "#14231f",
    letterSpacing: -0.7,
  },
  card: {
    backgroundColor: "#ffffff",
    borderRadius: 22,
    padding: 18,
    gap: 14,
    borderWidth: 1,
    borderColor: "rgba(20, 35, 31, 0.07)",
  },
  modeSwitch: {
    flexDirection: "row",
    backgroundColor: "#eff3e6",
    borderRadius: 12,
    padding: 4,
  },
  modeBtn: { flex: 1, borderRadius: 10, paddingVertical: 9, alignItems: "center" },
  modeBtnSelected: { backgroundColor: "#ffffff" },
  modeBtnText: { fontSize: 13, color: "#64716a", fontWeight: "500" },
  modeBtnTextSelected: { color: "#14231f", fontWeight: "700" },
  field: { gap: 6 },
  label: { fontSize: 13, fontWeight: "600", color: "#14231f" },
  input: {
    backgroundColor: "#ffffff",
    borderWidth: 1,
    borderColor: "rgba(20, 35, 31, 0.14)",
    borderRadius: 15,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 14,
    color: "#14231f",
  },
  passwordWrap: { flexDirection: "row", alignItems: "center", gap: 8 },
  passwordInput: { flex: 1 },
  toggleBtn: { paddingHorizontal: 10, paddingVertical: 8 },
  toggleText: { fontSize: 12, fontWeight: "700", color: "#64716a" },
  helper: { fontSize: 11, color: "#64716a" },
  errorBox: {
    backgroundColor: "#fdecec",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: { fontSize: 12, fontWeight: "700", color: "#9e2a2b" },
  loadingBtn: {
    backgroundColor: "#14231f",
    borderRadius: 15,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  submitBtn: {
    backgroundColor: "#14231f",
    borderRadius: 15,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  submitText: { color: "#ffffff", fontSize: 15, fontWeight: "700" },
  footer: { flexDirection: "row", justifyContent: "center", alignItems: "center" },
  footerText: { fontSize: 12, color: "#64716a" },
  footerLink: { fontSize: 12, fontWeight: "700", color: "#14231f" },
});
