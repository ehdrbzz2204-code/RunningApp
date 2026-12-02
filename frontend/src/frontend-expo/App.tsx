import React, { useEffect, useState } from "react";
import { ActivityIndicator, SafeAreaView, StyleSheet, View } from "react-native";
import { AuthApiClient, type SavedSession } from "./src/api/authApi";
import { AuthScreen } from "./src/screens/AuthScreen";
import { RunningHomeScreen } from "./src/screens/RunningHomeScreen";
import { sessionStore } from "./src/storage/sessionStore";
import { colors } from "./src/theme/tokens";

const authApi = new AuthApiClient("http://10.0.2.2:3000");

export default function App() {
  const [booting, setBooting] = useState(true);
  const [session, setSession] = useState<SavedSession | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    sessionStore
      .loadSession()
      .then((saved) => {
        if (mounted && saved) setSession(saved);
      })
      .finally(() => {
        if (mounted) setBooting(false);
      });
    return () => {
      mounted = false;
    };
  }, []);

  const handleSubmit = async (
    isRegister: boolean,
    email: string,
    password: string,
  ) => {
    setIsLoading(true);
    setErrorMessage(null);
    try {
      if (isRegister) {
        const reg = await authApi.register(email, password);
        if (!reg.ok) {
          setErrorMessage(reg.message);
          return;
        }
      }
      const loginRes = await authApi.login(email, password);
      if (!loginRes.ok) {
        setErrorMessage(loginRes.message);
        return;
      }
      await sessionStore.saveSession(loginRes.data);
      setSession(loginRes.data);
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    if (session?.accessToken) {
      await authApi.logout(session.accessToken);
    }
    await sessionStore.clearSession();
    setSession(null);
  };

  if (booting) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator size="large" color={colors.ink} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      {session ? (
        <View style={styles.flexOne}>
          <RunningHomeScreen session={session} onLogout={handleLogout} />
        </View>
      ) : (
        <AuthScreen
          isLoading={isLoading}
          errorMessage={errorMessage}
          onSubmit={handleSubmit}
          onClearError={() => setErrorMessage(null)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.paper },
  flexOne: { flex: 1 },
  center: {
    flex: 1,
    backgroundColor: colors.paper,
    justifyContent: "center",
    alignItems: "center",
  },
});
