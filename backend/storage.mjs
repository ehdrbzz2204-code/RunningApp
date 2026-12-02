import { randomUUID } from "node:crypto";

export function createStorage(db) {
  db.exec(`
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      client_run_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      UNIQUE (user_id, client_run_id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS active_goals (
      user_id TEXT PRIMARY KEY NOT NULL,
      payload TEXT NOT NULL
    ) STRICT;
  `);

  db.exec("BEGIN IMMEDIATE");
  try {
    if (!db.prepare("PRAGMA table_info(active_goals)").all().some(({ name }) => name === "goal_id")) {
      db.exec("ALTER TABLE active_goals ADD COLUMN goal_id TEXT");
      db.exec("UPDATE active_goals SET goal_id = lower(hex(randomblob(16)))");
    }
    db.exec(`
      CREATE TABLE IF NOT EXISTS goal_achievements (
        goal_id TEXT PRIMARY KEY NOT NULL,
        user_id TEXT NOT NULL,
        goal TEXT NOT NULL,
        run_id TEXT NOT NULL REFERENCES runs(id),
        achieved_at TEXT NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS goal_achievements_user ON goal_achievements(user_id, achieved_at);
    `);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }

  const insertRun = db.prepare(`
    INSERT INTO runs (id, user_id, client_run_id, payload) VALUES (?, ?, ?, ?)
    ON CONFLICT (user_id, client_run_id) DO NOTHING
  `);
  const findRun = db.prepare("SELECT id, payload FROM runs WHERE user_id = ? AND client_run_id = ?");
  const findAssessmentRuns = db.prepare(`
    SELECT json_extract(payload, '$.distanceMeters') AS distanceMeters,
           json_extract(payload, '$.movingSeconds') AS movingSeconds
    FROM runs
    WHERE user_id = ?
      AND json_extract(payload, '$.type') = 'assessment'
      AND json_extract(payload, '$.distanceMeters') >= ?
    ORDER BY rowid
    LIMIT ?
  `);
  const findGoal = db.prepare(`
    SELECT g.payload, g.goal_id, a.run_id, a.achieved_at FROM active_goals g
    LEFT JOIN goal_achievements a ON a.goal_id = g.goal_id AND a.user_id = g.user_id
    WHERE g.user_id = ?
  `);
  const findAchievement = db.prepare("SELECT 1 FROM goal_achievements WHERE user_id = ? AND goal_id = ?");
  const achievements = db.prepare(`
    SELECT goal_id, goal, run_id, achieved_at FROM goal_achievements
    WHERE user_id = ? ORDER BY achieved_at DESC, rowid DESC
  `);
  const recordAchievement = db.prepare(`
    INSERT INTO goal_achievements (goal_id, user_id, goal, run_id, achieved_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT (goal_id) DO NOTHING
  `);
  const upsertGoal = db.prepare(`
    INSERT INTO active_goals (user_id, payload, goal_id) VALUES (?, ?, ?)
    ON CONFLICT (user_id) DO UPDATE SET payload = excluded.payload, goal_id = excluded.goal_id
    WHERE active_goals.payload <> excluded.payload
    RETURNING goal_id
  `);

  function getActiveGoal(userId) {
    const saved = findGoal.get(userId);
    if (!saved) return { goal: null };
    return {
      goal: JSON.parse(saved.payload),
      goalProgress: {
        goalId: saved.goal_id,
        status: saved.run_id ? "achieved" : "active",
        achievedRunId: saved.run_id,
        achievedAt: saved.achieved_at,
      },
    };
  }

  return {
    hasRun(userId, clientRunId) {
      return Boolean(findRun.get(userId, clientRunId));
    },
    saveRun(userId, run) {
      const payload = JSON.stringify(run);
      const result = insertRun.run(randomUUID(), userId, run.clientRunId, payload);
      const saved = findRun.get(userId, run.clientRunId);
      if (saved.payload !== payload) return null;
      return { created: result.changes > 0, run: { id: saved.id, ...run } };
    },
    getAssessmentRuns(userId, { minimumDistanceMeters, requiredRuns }) {
      return findAssessmentRuns.all(userId, minimumDistanceMeters, requiredRuns);
    },
    getActiveGoal,
    putActiveGoal(userId, goal) {
      const saved = upsertGoal.get(userId, JSON.stringify(goal), randomUUID());
      if (!saved) return getActiveGoal(userId);
      return {
        goal,
        goalProgress: { goalId: saved.goal_id, status: "active", achievedRunId: null, achievedAt: null },
      };
    },
    hasGoalAchievement(userId, goalId) {
      return Boolean(findAchievement.get(userId, goalId));
    },
    recordGoalAchievement(userId, goalId, goal, runId) {
      recordAchievement.run(goalId, userId, goal, runId, new Date().toISOString());
    },
    listGoalAchievements(userId) {
      return achievements.all(userId).map((row) => ({
        goalId: row.goal_id,
        goal: JSON.parse(row.goal),
        achievedRunId: row.run_id,
        achievedAt: row.achieved_at,
      }));
    },
  };
}
