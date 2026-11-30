import type { SavedMissionRun } from "../types/running";

const CHECKPOINT_PREFIX = "mission_checkpoint_v1_";
const memoryStore = new Map<string, string>();

async function readCheckpointRaw(key: string): Promise<string | null> {
  try {
    const AsyncStorageModule = await import("@react-native-async-storage/async-storage");
    return await AsyncStorageModule.default.getItem(key);
  } catch {
    return memoryStore.get(key) ?? null;
  }
}

async function writeCheckpointRaw(key: string, value: string | null): Promise<void> {
  if (value === null) {
    memoryStore.delete(key);
  } else {
    memoryStore.set(key, value);
  }
  try {
    const AsyncStorageModule = await import("@react-native-async-storage/async-storage");
    if (value === null) {
      await AsyncStorageModule.default.removeItem(key);
    } else {
      await AsyncStorageModule.default.setItem(key, value);
    }
  } catch {
    // fallback in memoryStore already updated
  }
}

export class MissionCheckpointStore {
  private readonly key: string;

  constructor(userId: string) {
    this.key = `${CHECKPOINT_PREFIX}${userId}`;
  }

  async load(): Promise<SavedMissionRun | null> {
    const raw = await readCheckpointRaw(this.key);
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as SavedMissionRun;
      if (!parsed.missionId || !parsed.run?.clientRunId) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async save(checkpoint: SavedMissionRun): Promise<boolean> {
    try {
      await writeCheckpointRaw(this.key, JSON.stringify(checkpoint));
      return true;
    } catch {
      return false;
    }
  }

  async clear(): Promise<void> {
    await writeCheckpointRaw(this.key, null);
  }
}
