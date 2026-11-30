import AsyncStorage from "@react-native-async-storage/async-storage";
import type { RunRecordItem } from "../types/running";

export interface QueuedRunItem {
  userId: string;
  title: string;
  record: RunRecordItem;
  queuedAt: string;
}

const OUTBOX_KEY_PREFIX = "@runningapp:run-outbox:";

export class RunOutboxStore {
  private keyFor(userId: string): string {
    return `${OUTBOX_KEY_PREFIX}${encodeURIComponent(userId || "guest")}`;
  }

  async load(userId: string): Promise<QueuedRunItem[]> {
    const raw = await AsyncStorage.getItem(this.keyFor(userId));
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as QueuedRunItem[]) : [];
    } catch {
      return [];
    }
  }

  async enqueue(userId: string, item: Omit<QueuedRunItem, "userId" | "queuedAt">): Promise<void> {
    const list = await this.load(userId);
    const exists = list.some((x) => x.record.clientRunId === item.record.clientRunId);
    if (exists) return;
    const next: QueuedRunItem[] = [
      ...list,
      {
        userId,
        title: item.title,
        record: item.record,
        queuedAt: new Date().toISOString(),
      },
    ];
    await AsyncStorage.setItem(this.keyFor(userId), JSON.stringify(next));
  }

  async remove(userId: string, clientRunId: string): Promise<void> {
    const list = await this.load(userId);
    const filtered = list.filter((x) => x.record.clientRunId !== clientRunId);
    await AsyncStorage.setItem(this.keyFor(userId), JSON.stringify(filtered));
  }
}
