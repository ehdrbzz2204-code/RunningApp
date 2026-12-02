import type { SavedSession } from "../api/authApi";

const SESSION_KEY = "running_auth_session_v1";
let memoryFallback: string | null = null;

async function readRaw(): Promise<string | null> {
  try {
    const SecureStore = await import("expo-secure-store");
    return await SecureStore.getItemAsync(SESSION_KEY);
  } catch {
    return memoryFallback;
  }
}

async function writeRaw(value: string | null): Promise<void> {
  memoryFallback = value;
  try {
    const SecureStore = await import("expo-secure-store");
    if (value === null) {
      await SecureStore.deleteItemAsync(SESSION_KEY);
    } else {
      await SecureStore.setItemAsync(SESSION_KEY, value);
    }
  } catch {
    // fallback already updated
  }
}

export const sessionStore = {
  async saveSession(session: SavedSession): Promise<void> {
    await writeRaw(JSON.stringify(session));
  },

  async loadSession(): Promise<SavedSession | null> {
    const raw = await readRaw();
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as SavedSession;
      if (!parsed.accessToken || !parsed.userId || !parsed.email) return null;
      return parsed;
    } catch {
      return null;
    }
  },

  async clearSession(): Promise<void> {
    await writeRaw(null);
  },
};

