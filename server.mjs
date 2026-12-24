import { createServer } from "node:http";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";

const PROJECT_DIR = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = join(PROJECT_DIR, "public");
const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".woff2": "font/woff2",
};
const scryptAsync = promisify(scrypt);
const SESSION_MS = 14 * 24 * 60 * 60 * 1000;
const SCRYPT_OPTIONS = { N: 16_384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const COOKIE_NAME = "daymark_session";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; object-src 'none'",
  );
}

function sendJson(response, status, value, headers = {}) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  response.end(JSON.stringify(value));
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 32 * 1024) throw new HttpError(413, "Request is too large");
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!value || Array.isArray(value) || typeof value !== "object") throw new Error("Not an object");
    return value;
  } catch {
    throw new HttpError(400, "Request must be a JSON object");
  }
}

function normalizeUsername(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function publicUser(row) {
  return { id: row.id, username: row.username, displayName: row.display_name };
}

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

function sessionCookie(token, maxAge = SESSION_MS / 1000) {
  return `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
}

function getCookie(request) {
  const cookie = request.headers.cookie?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  return cookie ? cookie.slice(COOKIE_NAME.length + 1) : "";
}

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

function requireSession(session) {
  if (!session) throw new HttpError(401, "Sign in to continue.");
}

function requireCsrf(request, session) {
  requireSession(session);
  if (request.headers["x-csrf-token"] !== session.csrfToken) throw new HttpError(403, "Invalid request token.");
}

function taskView(row) {
  return {
    id: Number(row.id),
    title: row.title,
    dueDate: row.due_date,
    estimateMinutes: row.estimate_minutes,
    priority: row.priority,
    status: row.status,
    completedAt: row.completed_at,
    createdAt: row.created_at,
  };
}

function timeEntryView(row) {
  return { id: Number(row.id), date: row.entry_date, label: row.label, category: row.category, minutes: row.minutes, createdAt: row.created_at };
}

function goalView(row, history = []) {
  return {
    id: Number(row.id),
    title: row.title,
    kind: row.kind,
    target: row.target,
    checkedIn: Boolean(row.checked_in),
    history,
    createdAt: row.created_at,
  };
}

function tradeView(row) {
  return {
    id: Number(row.id), date: row.trade_date, instrument: row.instrument, setup: row.setup,
    side: row.side, result: row.result, resultAmount: row.result_amount,
    notes: row.notes, followedPlan: Boolean(row.followed_plan), createdAt: row.created_at,
  };
}

function reflectionView(row) {
  return { date: row.reflection_date, win: row.win, improve: row.improve, tomorrow: row.tomorrow, updatedAt: row.updated_at };
}

function createSchema(database) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      csrf_token TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      due_date TEXT NOT NULL,
      estimate_minutes INTEGER NOT NULL,
      priority TEXT NOT NULL CHECK (priority IN ('low', 'normal', 'high')),
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS tasks_user_date_idx ON tasks(user_id, due_date, status);
    CREATE TABLE IF NOT EXISTS time_entries (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entry_date TEXT NOT NULL,
      label TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('focus', 'work', 'learning', 'personal', 'recovery')),
      minutes INTEGER NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS time_entries_user_date_idx ON time_entries(user_id, entry_date, id);
    CREATE TABLE IF NOT EXISTS goals (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('habit', 'goal')),
      target TEXT NOT NULL,
      archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS goals_user_kind_idx ON goals(user_id, kind, archived, id);
    CREATE TABLE IF NOT EXISTS habit_checkins (
      id INTEGER PRIMARY KEY,
      goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      checkin_date TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (goal_id, checkin_date)
    );
    CREATE INDEX IF NOT EXISTS habit_checkins_user_date_idx ON habit_checkins(user_id, checkin_date);
    CREATE TABLE IF NOT EXISTS habit_notes (
      id INTEGER PRIMARY KEY,
      goal_id INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      note_date TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS habit_notes_user_goal_date_idx ON habit_notes(user_id, goal_id, note_date);
    CREATE TABLE IF NOT EXISTS trades (
      id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      trade_date TEXT NOT NULL,
      instrument TEXT NOT NULL,
      setup TEXT NOT NULL,
      side TEXT NOT NULL CHECK (side IN ('long', 'short')),
      result TEXT NOT NULL CHECK (result IN ('win', 'loss', 'breakeven')),
      result_amount REAL,
      notes TEXT NOT NULL DEFAULT '',
      followed_plan INTEGER NOT NULL DEFAULT 0 CHECK (followed_plan IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS trades_user_date_idx ON trades(user_id, trade_date, id);
    CREATE TABLE IF NOT EXISTS reflections (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reflection_date TEXT NOT NULL,
      win TEXT NOT NULL DEFAULT '',
      improve TEXT NOT NULL DEFAULT '',
      tomorrow TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, reflection_date)
    );
    CREATE INDEX IF NOT EXISTS reflections_user_date_idx ON reflections(user_id, reflection_date);
  `);
}

function createSession(database, userId) {
  const token = randomBytes(32).toString("base64url");
  const csrfToken = randomBytes(24).toString("base64url");
  database.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)")
    .run(hashToken(token), userId, csrfToken, Date.now() + SESSION_MS);
  return { token, csrfToken };
}

function currentSession(request, database) {
  const token = getCookie(request);
  if (!token || token.length > 64) return null;
  const row = database.prepare(`
    SELECT s.token_hash, s.csrf_token, u.id, u.username, u.display_name
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?
  `).get(hashToken(token), Date.now());
  return row ? { user: publicUser(row), csrfToken: row.csrf_token, tokenHash: row.token_hash } : null;
}

async function passwordDigest(password, salt) {
  return Buffer.from(await scryptAsync(password, salt, 64, SCRYPT_OPTIONS));
}

async function storePassword(password) {
  const salt = randomBytes(16);
  const digest = await passwordDigest(password, salt);
  return `scrypt$16384$8$1$${salt.toString("base64url")}$${digest.toString("base64url")}`;
}

async function verifyPassword(password, stored) {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt" || parts[1] !== "16384" || parts[2] !== "8" || parts[3] !== "1") return false;
  const salt = Buffer.from(parts[4], "base64url");
  const expected = Buffer.from(parts[5], "base64url");
  const actual = await passwordDigest(password, salt);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function registerRoutes(app, database) {
  const authAttempts = new Map();
  const checkAttemptLimit = (request, route, limit) => {
    const key = `${route}:${request.socket.remoteAddress || "unknown"}`;
    const entry = authAttempts.get(key);
    if (entry && entry.resetAt > Date.now() && entry.count >= limit) throw new HttpError(429, "Too many attempts. Try again later.");
    return key;
  };
  const recordFailedAttempt = (key) => {
    const entry = authAttempts.get(key);
    if (!entry || entry.resetAt <= Date.now()) authAttempts.set(key, { count: 1, resetAt: Date.now() + 15 * 60 * 1000 });
    else entry.count += 1;
  };

  return async (request, response, url) => {
    if (request.method === "POST" && url.pathname === "/api/auth/register") {
      const body = await readJson(request);
      const username = normalizeUsername(body.username);
      const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";
      const password = typeof body.password === "string" ? body.password : "";
      const passwordLength = Array.from(password).length;
      if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) throw new HttpError(422, "Choose a username with 3–32 letters, numbers, dots, dashes, or underscores.");
      if (!displayName || Array.from(displayName).length > 50) throw new HttpError(422, "Display name must be 1–50 characters.");
      if (passwordLength < 12 || passwordLength > 128) throw new HttpError(422, "Password must be 12–128 characters.");
      const passwordHash = await storePassword(password);
      let result;
      try {
        result = database.prepare("INSERT INTO users (username, display_name, password_hash) VALUES (?, ?, ?)").run(username, displayName, passwordHash);
      } catch (error) {
        if (String(error.message).includes("UNIQUE constraint failed")) throw new HttpError(409, "That username is already taken.");
        throw error;
      }
      const session = createSession(database, Number(result.lastInsertRowid));
      return sendJson(response, 201, {
        user: { id: Number(result.lastInsertRowid), username, displayName },
        csrfToken: session.csrfToken,
      }, { "Set-Cookie": sessionCookie(session.token) });
    }

    if (request.method === "POST" && url.pathname === "/api/auth/login") {
      const key = checkAttemptLimit(request, "login", 12);
      const body = await readJson(request);
      const username = normalizeUsername(body.username);
      const password = typeof body.password === "string" ? body.password : "";
      const row = database.prepare("SELECT * FROM users WHERE username = ?").get(username);
      let passwordMatches = false;
      if (row) passwordMatches = await verifyPassword(password, row.password_hash);
      else await passwordDigest(password || "daymark-invalid-login", Buffer.alloc(16));
      if (!row || !passwordMatches) {
        recordFailedAttempt(key);
        throw new HttpError(401, "Username or password is incorrect.");
      }
      const session = createSession(database, row.id);
      return sendJson(response, 200, { user: publicUser(row), csrfToken: session.csrfToken }, { "Set-Cookie": sessionCookie(session.token) });
    }

    const session = currentSession(request, database);
    if (request.method === "GET" && url.pathname === "/api/me") {
      if (!session) throw new HttpError(401, "Sign in to continue.");
      return sendJson(response, 200, { user: session.user, csrfToken: session.csrfToken });
    }

    if (request.method === "POST" && url.pathname === "/api/auth/logout") {
      requireCsrf(request, session);
      database.prepare("DELETE FROM sessions WHERE token_hash = ?").run(session.tokenHash);
      return sendJson(response, 200, { ok: true }, { "Set-Cookie": sessionCookie("", 0) });
    }

    if (request.method === "GET" && url.pathname === "/api/tasks") {
      requireSession(session);
      const date = url.searchParams.get("date") || todayUtc();
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      const rows = database.prepare(`
        SELECT id, title, due_date, estimate_minutes, priority, status, completed_at, created_at
        FROM tasks WHERE user_id = ? AND due_date = ? ORDER BY CASE priority WHEN 'high' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END, id DESC
      `).all(session.user.id, date);
      return sendJson(response, 200, rows.map(taskView));
    }

    if (request.method === "POST" && url.pathname === "/api/tasks") {
      requireCsrf(request, session);
      const body = await readJson(request);
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const dueDate = body.dueDate === undefined ? todayUtc() : body.dueDate;
      const estimateMinutes = body.estimateMinutes === undefined ? 25 : Number(body.estimateMinutes);
      const priority = body.priority === undefined ? "normal" : body.priority;
      if (!title || Array.from(title).length > 160) throw new HttpError(422, "Task title must be 1–160 characters.");
      if (!isValidDate(dueDate)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      if (!Number.isInteger(estimateMinutes) || estimateMinutes < 5 || estimateMinutes > 480) throw new HttpError(422, "Estimate must be 5–480 minutes.");
      if (!["low", "normal", "high"].includes(priority)) throw new HttpError(422, "Choose a valid task priority.");
      const result = database.prepare("INSERT INTO tasks (user_id, title, due_date, estimate_minutes, priority) VALUES (?, ?, ?, ?, ?)")
        .run(session.user.id, title, dueDate, estimateMinutes, priority);
      const task = database.prepare("SELECT id, title, due_date, estimate_minutes, priority, status, completed_at, created_at FROM tasks WHERE id = ? AND user_id = ?")
        .get(Number(result.lastInsertRowid), session.user.id);
      return sendJson(response, 201, taskView(task));
    }

    const taskMatch = /^\/api\/tasks\/(\d+)$/.exec(url.pathname);
    if (taskMatch && request.method === "PATCH") {
      requireCsrf(request, session);
      const id = Number(taskMatch[1]);
      const body = await readJson(request);
      if (!["open", "done"].includes(body.status)) throw new HttpError(422, "Task status must be open or done.");
      const existing = database.prepare("SELECT id, completed_at FROM tasks WHERE id = ? AND user_id = ?").get(id, session.user.id);
      if (!existing) throw new HttpError(404, "Task not found.");
      const completedAt = body.status === "done" ? existing.completed_at || new Date().toISOString() : null;
      database.prepare("UPDATE tasks SET status = ?, completed_at = ? WHERE id = ? AND user_id = ?")
        .run(body.status, completedAt, id, session.user.id);
      const task = database.prepare("SELECT id, title, due_date, estimate_minutes, priority, status, completed_at, created_at FROM tasks WHERE id = ? AND user_id = ?")
        .get(id, session.user.id);
      return sendJson(response, 200, taskView(task));
    }

    if (taskMatch && request.method === "DELETE") {
      requireCsrf(request, session);
      const result = database.prepare("DELETE FROM tasks WHERE id = ? AND user_id = ?").run(Number(taskMatch[1]), session.user.id);
      if (!result.changes) throw new HttpError(404, "Task not found.");
      return sendJson(response, 200, { ok: true });
    }

    if (request.method === "GET" && url.pathname === "/api/time-entries") {
      requireSession(session);
      const date = url.searchParams.get("date") || todayUtc();
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      const rows = database.prepare(`
        SELECT id, entry_date, label, category, minutes, created_at FROM time_entries
        WHERE user_id = ? AND entry_date = ? ORDER BY id DESC
      `).all(session.user.id, date);
      return sendJson(response, 200, rows.map(timeEntryView));
    }

    if (request.method === "POST" && url.pathname === "/api/time-entries") {
      requireCsrf(request, session);
      const body = await readJson(request);
      const label = typeof body.label === "string" ? body.label.trim() : "";
      const category = body.category === undefined ? "focus" : body.category;
      const date = body.date === undefined ? todayUtc() : body.date;
      const minutes = Number(body.minutes);
      if (!label || Array.from(label).length > 100) throw new HttpError(422, "Time entry label must be 1–100 characters.");
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) throw new HttpError(422, "Time must be between 1 and 1,440 minutes.");
      if (!["focus", "work", "learning", "personal", "recovery"].includes(category)) throw new HttpError(422, "Choose a valid time category.");
      const result = database.prepare("INSERT INTO time_entries (user_id, entry_date, label, category, minutes) VALUES (?, ?, ?, ?, ?)")
        .run(session.user.id, date, label, category, minutes);
      const entry = database.prepare("SELECT id, entry_date, label, category, minutes, created_at FROM time_entries WHERE id = ? AND user_id = ?")
        .get(Number(result.lastInsertRowid), session.user.id);
      return sendJson(response, 201, timeEntryView(entry));
    }

    const timeEntryMatch = /^\/api\/time-entries\/(\d+)$/.exec(url.pathname);
    if (timeEntryMatch && request.method === "DELETE") {
      requireCsrf(request, session);
      const result = database.prepare("DELETE FROM time_entries WHERE id = ? AND user_id = ?").run(Number(timeEntryMatch[1]), session.user.id);
      if (!result.changes) throw new HttpError(404, "Time entry not found.");
      return sendJson(response, 200, { ok: true });
    }

    if (request.method === "GET" && url.pathname === "/api/goals") {
      requireSession(session);
      const date = url.searchParams.get("date") || todayUtc();
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      const rows = database.prepare(`
        SELECT g.id, g.title, g.kind, g.target, g.created_at,
          EXISTS(SELECT 1 FROM habit_checkins c WHERE c.goal_id = g.id AND c.user_id = g.user_id AND c.checkin_date = ?) AS checked_in
        FROM goals g WHERE g.user_id = ? AND g.archived = 0
        ORDER BY CASE g.kind WHEN 'habit' THEN 0 ELSE 1 END, g.id DESC
      `).all(date, session.user.id);
      const end = new Date(`${date}T00:00:00.000Z`);
      const historyDates = Array.from({ length: 28 }, (_, index) => {
        const day = new Date(end);
        day.setUTCDate(end.getUTCDate() - 27 + index);
        return day.toISOString().slice(0, 10);
      });
      const checks = database.prepare(`
        SELECT goal_id, checkin_date FROM habit_checkins
        WHERE user_id = ? AND checkin_date >= ? AND checkin_date <= ?
      `).all(session.user.id, historyDates[0], date);
      const checked = new Set(checks.map((check) => `${Number(check.goal_id)}:${check.checkin_date}`));
      return sendJson(response, 200, rows.map((row) => goalView(row, historyDates.map((historyDate) => ({
        date: historyDate,
        checked: checked.has(`${Number(row.id)}:${historyDate}`),
      })))));
    }

    if (request.method === "POST" && url.pathname === "/api/goals") {
      requireCsrf(request, session);
      const body = await readJson(request);
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const kind = body.kind === undefined ? "goal" : body.kind;
      const target = body.target === undefined ? "" : body.target;
      if (!title || Array.from(title).length > 100) throw new HttpError(422, "Goal or habit title must be 1–100 characters.");
      if (!["habit", "goal"].includes(kind)) throw new HttpError(422, "Choose habit or goal.");
      if (typeof target !== "string" || Array.from(target).length > 80) throw new HttpError(422, "Target must be 0–80 characters.");
      const result = database.prepare("INSERT INTO goals (user_id, title, kind, target) VALUES (?, ?, ?, ?)")
        .run(session.user.id, title, kind, target.trim());
      const date = todayUtc();
      const row = database.prepare(`
        SELECT g.id, g.title, g.kind, g.target, g.created_at,
          EXISTS(SELECT 1 FROM habit_checkins c WHERE c.goal_id = g.id AND c.checkin_date = ?) AS checked_in
        FROM goals g WHERE g.id = ? AND g.user_id = ?
      `).get(date, Number(result.lastInsertRowid), session.user.id);
      return sendJson(response, 201, goalView(row));
    }

    const goalCheckinMatch = /^\/api\/goals\/(\d+)\/checkins$/.exec(url.pathname);
    if (goalCheckinMatch && request.method === "POST") {
      requireCsrf(request, session);
      const body = await readJson(request);
      const date = body.date === undefined ? todayUtc() : body.date;
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      const goal = database.prepare("SELECT id FROM goals WHERE id = ? AND user_id = ? AND kind = 'habit' AND archived = 0")
        .get(Number(goalCheckinMatch[1]), session.user.id);
      if (!goal) throw new HttpError(404, "Habit not found.");
      database.prepare("INSERT OR IGNORE INTO habit_checkins (goal_id, user_id, checkin_date) VALUES (?, ?, ?)")
        .run(goal.id, session.user.id, date);
      return sendJson(response, 200, { ok: true, checkedIn: true, date });
    }

    const goalMatch = /^\/api\/goals\/(\d+)$/.exec(url.pathname);
    if (goalMatch && request.method === "DELETE") {
      requireCsrf(request, session);
      const result = database.prepare("UPDATE goals SET archived = 1 WHERE id = ? AND user_id = ?")
        .run(Number(goalMatch[1]), session.user.id);
      if (!result.changes) throw new HttpError(404, "Goal not found.");
      return sendJson(response, 200, { ok: true });
    }

    if (goalCheckinMatch && request.method === "DELETE") {
      requireCsrf(request, session);
      const date = url.searchParams.get("date") || todayUtc();
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      const result = database.prepare(`
        DELETE FROM habit_checkins WHERE goal_id = ? AND user_id = ? AND checkin_date = ?
      `).run(Number(goalCheckinMatch[1]), session.user.id, date);
      return sendJson(response, 200, { ok: true, checkedIn: false, date, removed: result.changes > 0 });
    }

    const goalNotesMatch = /^\/api\/goals\/(\d+)\/notes$/.exec(url.pathname);
    if (goalNotesMatch && request.method === "GET") {
      requireSession(session);
      const date = url.searchParams.get("date") || todayUtc();
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      const goal = database.prepare("SELECT id FROM goals WHERE id = ? AND user_id = ? AND kind = 'habit'")
        .get(Number(goalNotesMatch[1]), session.user.id);
      if (!goal) throw new HttpError(404, "Habit not found.");
      const rows = database.prepare(`
        SELECT id, note_date, note, created_at FROM habit_notes
        WHERE goal_id = ? AND user_id = ? AND note_date = ? ORDER BY id DESC
      `).all(goal.id, session.user.id, date);
      return sendJson(response, 200, rows.map((row) => ({
        id: Number(row.id), date: row.note_date, note: row.note, createdAt: row.created_at,
      })));
    }

    if (goalNotesMatch && request.method === "POST") {
      requireCsrf(request, session);
      const body = await readJson(request);
      const date = body.date === undefined ? todayUtc() : body.date;
      const note = typeof body.note === "string" ? body.note.trim() : "";
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      if (!note || Array.from(note).length > 500) throw new HttpError(422, "A habit note must be 1–500 characters.");
      const goal = database.prepare("SELECT id FROM goals WHERE id = ? AND user_id = ? AND kind = 'habit' AND archived = 0")
        .get(Number(goalNotesMatch[1]), session.user.id);
      if (!goal) throw new HttpError(404, "Habit not found.");
      const result = database.prepare("INSERT INTO habit_notes (goal_id, user_id, note_date, note) VALUES (?, ?, ?, ?)")
        .run(goal.id, session.user.id, date, note);
      return sendJson(response, 201, { id: Number(result.lastInsertRowid), date, note });
    }

    const goalNoteMatch = /^\/api\/goals\/(\d+)\/notes\/(\d+)$/.exec(url.pathname);
    if (goalNoteMatch && request.method === "DELETE") {
      requireCsrf(request, session);
      const result = database.prepare("DELETE FROM habit_notes WHERE id = ? AND goal_id = ? AND user_id = ?")
        .run(Number(goalNoteMatch[2]), Number(goalNoteMatch[1]), session.user.id);
      if (!result.changes) throw new HttpError(404, "Habit note not found.");
      return sendJson(response, 200, { ok: true });
    }

    if (request.method === "GET" && url.pathname === "/api/trades") {
      requireSession(session);
      const date = url.searchParams.get("date");
      if (date && !isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      const rows = date
        ? database.prepare("SELECT id, trade_date, instrument, setup, side, result, result_amount, notes, followed_plan, created_at FROM trades WHERE user_id = ? AND trade_date = ? ORDER BY id DESC").all(session.user.id, date)
        : database.prepare("SELECT id, trade_date, instrument, setup, side, result, result_amount, notes, followed_plan, created_at FROM trades WHERE user_id = ? ORDER BY trade_date DESC, id DESC LIMIT 50").all(session.user.id);
      return sendJson(response, 200, rows.map(tradeView));
    }

    if (request.method === "POST" && url.pathname === "/api/trades") {
      requireCsrf(request, session);
      const body = await readJson(request);
      const tradeDate = body.date === undefined ? todayUtc() : body.date;
      const instrument = typeof body.instrument === "string" ? body.instrument.trim().toUpperCase() : "";
      const setup = typeof body.setup === "string" ? body.setup.trim() : "";
      const side = body.side;
      const result = body.result;
      const resultAmount = body.resultAmount === undefined || body.resultAmount === "" ? null : Number(body.resultAmount);
      const notes = body.notes === undefined ? "" : body.notes;
      const followedPlan = body.followedPlan === undefined ? false : body.followedPlan;
      if (!isValidDate(tradeDate)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      if (!instrument || Array.from(instrument).length > 30 || !/^[A-Z0-9][A-Z0-9._/-]*$/.test(instrument)) throw new HttpError(422, "Enter a valid symbol or market name.");
      if (!setup || Array.from(setup).length > 100) throw new HttpError(422, "Trade setup must be 1–100 characters.");
      if (!["long", "short"].includes(side)) throw new HttpError(422, "Trade side must be long or short.");
      if (!["win", "loss", "breakeven"].includes(result)) throw new HttpError(422, "Choose win, loss, or breakeven.");
      if (resultAmount !== null && (!Number.isFinite(resultAmount) || Math.abs(resultAmount) > 1e12)) throw new HttpError(422, "Trade result must be a valid number.");
      if (typeof notes !== "string" || Array.from(notes).length > 2000) throw new HttpError(422, "Trade notes must be 0–2,000 characters.");
      if (typeof followedPlan !== "boolean") throw new HttpError(422, "Followed-plan status must be true or false.");
      const resultRow = database.prepare("INSERT INTO trades (user_id, trade_date, instrument, setup, side, result, result_amount, notes, followed_plan) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(session.user.id, tradeDate, instrument, setup, side, result, resultAmount, notes.trim(), followedPlan ? 1 : 0);
      const row = database.prepare("SELECT id, trade_date, instrument, setup, side, result, result_amount, notes, followed_plan, created_at FROM trades WHERE id = ? AND user_id = ?")
        .get(Number(resultRow.lastInsertRowid), session.user.id);
      return sendJson(response, 201, tradeView(row));
    }

    const tradeMatch = /^\/api\/trades\/(\d+)$/.exec(url.pathname);
    if (tradeMatch && request.method === "DELETE") {
      requireCsrf(request, session);
      const result = database.prepare("DELETE FROM trades WHERE id = ? AND user_id = ?").run(Number(tradeMatch[1]), session.user.id);
      if (!result.changes) throw new HttpError(404, "Trade not found.");
      return sendJson(response, 200, { ok: true });
    }

    if (request.method === "GET" && url.pathname === "/api/reflections") {
      requireSession(session);
      const date = url.searchParams.get("date") || todayUtc();
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      const row = database.prepare(`
        SELECT reflection_date, win, improve, tomorrow, updated_at FROM reflections
        WHERE user_id = ? AND reflection_date = ?
      `).get(session.user.id, date);
      return sendJson(response, 200, row ? reflectionView(row) : { date, win: "", improve: "", tomorrow: "", updatedAt: null });
    }

    if (request.method === "POST" && url.pathname === "/api/reflections") {
      requireCsrf(request, session);
      const body = await readJson(request);
      const date = body.date === undefined ? todayUtc() : body.date;
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      for (const field of ["win", "improve", "tomorrow"]) {
        if (typeof body[field] !== "string" || Array.from(body[field]).length > 500) {
          throw new HttpError(422, "Each reflection answer must be 0–500 characters.");
        }
      }
      const existing = database.prepare("SELECT 1 FROM reflections WHERE user_id = ? AND reflection_date = ?").get(session.user.id, date);
      database.prepare(`
        INSERT INTO reflections (user_id, reflection_date, win, improve, tomorrow, updated_at)
        VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(user_id, reflection_date) DO UPDATE SET
          win = excluded.win, improve = excluded.improve,
          tomorrow = excluded.tomorrow, updated_at = CURRENT_TIMESTAMP
      `).run(session.user.id, date, body.win.trim(), body.improve.trim(), body.tomorrow.trim());
      const row = database.prepare("SELECT reflection_date, win, improve, tomorrow, updated_at FROM reflections WHERE user_id = ? AND reflection_date = ?")
        .get(session.user.id, date);
      return sendJson(response, existing ? 200 : 201, reflectionView(row));
    }

    if (request.method === "GET" && url.pathname === "/api/insights") {
      requireSession(session);
      const date = url.searchParams.get("date") || todayUtc();
      if (!isValidDate(date)) throw new HttpError(422, "Use a valid date in YYYY-MM-DD format.");
      const finalDay = new Date(`${date}T00:00:00.000Z`);
      const period = Array.from({ length: 7 }, (_, index) => {
        const day = new Date(finalDay);
        day.setUTCDate(finalDay.getUTCDate() - 6 + index);
        return day.toISOString().slice(0, 10);
      });
      const start = period[0];
      const tasks = database.prepare(`
        SELECT due_date, COUNT(*) AS total, SUM(CASE WHEN status = 'done' THEN 1 ELSE 0 END) AS completed
        FROM tasks WHERE user_id = ? AND due_date >= ? AND due_date <= ? GROUP BY due_date
      `).all(session.user.id, start, date);
      const time = database.prepare(`
        SELECT entry_date, SUM(CASE WHEN category = 'focus' THEN minutes ELSE 0 END) AS focus_minutes
        FROM time_entries WHERE user_id = ? AND entry_date >= ? AND entry_date <= ? GROUP BY entry_date
      `).all(session.user.id, start, date);
      const habits = database.prepare(`
        SELECT checkin_date, COUNT(*) AS completed FROM habit_checkins
        WHERE user_id = ? AND checkin_date >= ? AND checkin_date <= ? GROUP BY checkin_date
      `).all(session.user.id, start, date);
      const trades = database.prepare(`
        SELECT trade_date, COUNT(*) AS total,
          SUM(CASE WHEN result = 'win' THEN 1 ELSE 0 END) AS wins,
          ROUND(COALESCE(SUM(result_amount), 0), 2) AS net,
          SUM(followed_plan) AS followed_plan
        FROM trades WHERE user_id = ? AND trade_date >= ? AND trade_date <= ? GROUP BY trade_date
      `).all(session.user.id, start, date);
      const byDate = new Map(period.map((day) => [day, {
        date: day, tasks: { total: 0, completed: 0 }, focusMinutes: 0, habitsCompleted: 0,
        trades: { total: 0, wins: 0, net: 0, followedPlan: 0 },
      }]));
      for (const task of tasks) Object.assign(byDate.get(task.due_date).tasks, {
        total: Number(task.total), completed: Number(task.completed || 0),
      });
      for (const entry of time) byDate.get(entry.entry_date).focusMinutes = Number(entry.focus_minutes || 0);
      for (const habit of habits) byDate.get(habit.checkin_date).habitsCompleted = Number(habit.completed);
      for (const trade of trades) Object.assign(byDate.get(trade.trade_date).trades, {
        total: Number(trade.total), wins: Number(trade.wins || 0), net: Number(trade.net || 0),
        followedPlan: Number(trade.followed_plan || 0),
      });
      return sendJson(response, 200, { from: start, to: date, days: [...byDate.values()] });
    }

    return null;
  };
}

export function createApp({ databasePath = join(PROJECT_DIR, "data", "daymark.sqlite") } = {}) {
  if (databasePath !== ":memory:") mkdirSync(dirname(databasePath), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(databasePath);
  database.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;");
  createSchema(database);

  const routeApi = registerRoutes(null, database);
  const app = createServer(async (request, response) => {
    setSecurityHeaders(response);
    const url = new URL(request.url, "http://localhost");
    try {
      if (url.pathname === "/api/health" && request.method === "GET") {
        return sendJson(response, 200, { status: "ok", app: "Daymark" });
      }
      if (url.pathname.startsWith("/api/")) {
        const result = await routeApi(request, response, url);
        if (result !== null) return result;
        return sendJson(response, 404, { error: "Not found" });
      }
      if (request.method === "GET" && (["/", "/app.js", "/styles.css", "/theme-light.css"].includes(url.pathname) || /^\/fonts\/[A-Za-z0-9._-]+\.woff2$/.test(url.pathname))) {
        const filename = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
        try {
          const body = readFileSync(join(PUBLIC_DIR, filename));
          response.writeHead(200, { "Content-Type": CONTENT_TYPES[extname(filename)], "Cache-Control": "no-cache" });
          response.end(body);
        } catch {
          response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
          response.end("Not found");
        }
        return;
      }
      return sendJson(response, 404, { error: "Not found" });
    } catch (error) {
      if (response.headersSent) return response.destroy();
      if (error instanceof HttpError) return sendJson(response, error.status, { error: error.message });
      console.error("Daymark request failed:", error.message);
      return sendJson(response, 500, { error: "An unexpected error occurred." });
    }
  });
  app.database = database;
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const app = createApp();
  const host = process.env.DAYMARK_HOST || "127.0.0.1";
  const port = Number(process.env.PORT || 3000);
  app.listen(port, host, () => console.log(`Daymark listening on http://${host}:${port}`));
}
