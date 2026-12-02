import { createHash } from "node:crypto";

function sortedObject(_key, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]));
}

export function createAnalysisCache(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS analysis_cache (
      user_id TEXT NOT NULL,
      target TEXT NOT NULL,
      version TEXT NOT NULL,
      input_hash TEXT NOT NULL,
      result TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, target, version, input_hash)
    ) STRICT;
  `);
  const select = db.prepare(`
    SELECT result, created_at FROM analysis_cache
    WHERE user_id = ? AND target = ? AND version = ? AND input_hash = ?
  `);
  const insert = db.prepare(`
    INSERT INTO analysis_cache (user_id, target, version, input_hash, result, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (user_id, target, version, input_hash) DO NOTHING
  `);
  const inFlight = new Map();

  function parameters({ userId, target, version, input }) {
    const hash = createHash("sha256").update(JSON.stringify(input, sortedObject)).digest("hex");
    return [userId, target, version, hash];
  }

  function lookup(keys) {
    const row = select.get(...keys);
    return row ? { result: JSON.parse(row.result), createdAt: row.created_at } : null;
  }

  return {
    get(key) {
      return lookup(parameters(key));
    },
    async getOrGenerate(key, generate) {
      const keys = parameters(key);
      const saved = lookup(keys);
      if (saved) return saved;
      const pendingKey = JSON.stringify(keys);
      if (inFlight.has(pendingKey)) return inFlight.get(pendingKey);

      const pending = Promise.resolve().then(async () => {
        const result = await generate();
        if (result.status !== "ready") return { result, createdAt: null };
        insert.run(...keys, JSON.stringify(result), new Date().toISOString());
        return lookup(keys);
      });
      inFlight.set(pendingKey, pending);
      try {
        return await pending;
      } finally {
        inFlight.delete(pendingKey);
      }
    },
  };
}
