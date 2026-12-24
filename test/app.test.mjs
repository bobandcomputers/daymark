import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "../server.mjs";

let app;
let baseUrl;

before(async () => {
  app = createApp({ databasePath: ":memory:" });
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${app.address().port}`;
});

after(async () => {
  await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
  app.database?.close();
});

async function postJson(path, body, headers = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

async function createTestAccount(username) {
  const response = await postJson("/api/auth/register", {
    username,
    displayName: username,
    password: "this-is-a-test-password",
  });
  assert.equal(response.status, 201);
  const body = await response.json();
  return { cookie: response.headers.get("set-cookie").split(";", 1)[0], csrfToken: body.csrfToken, user: body.user };
}

async function accountRequest(account, path, method = "GET", body) {
  return fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Cookie: account.cookie,
      ...(method !== "GET" ? { "x-csrf-token": account.csrfToken } : {}),
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function accountPost(account, path, body) {
  return accountRequest(account, path, "POST", body);
}

test("health endpoint confirms the app is running without authentication", async () => {
  const response = await fetch(`${baseUrl}/api/health`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok", app: "Daymark" });
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
});

test("a new account can register and receives a private session without exposing its password", async () => {
  const response = await postJson("/api/auth/register", { username: "mira", displayName: "Mira", password: "more-focus-in-2026" });
  assert.equal(response.status, 201);
  assert.match(response.headers.get("set-cookie"), /^daymark_session=[A-Za-z0-9_-]+; HttpOnly; Secure; SameSite=Lax/);
  const body = await response.json();
  assert.deepEqual(body.user, { id: 1, username: "mira", displayName: "Mira" });
  assert.match(body.csrfToken, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(JSON.stringify(body).includes("more-focus-in-2026"), false);
  const cookie = response.headers.get("set-cookie").split(";", 1)[0];
  const me = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: cookie } });
  assert.deepEqual(await me.json(), { user: body.user, csrfToken: body.csrfToken });
});

test("accounts reject weak passwords and duplicate usernames", async () => {
  const weak = await postJson("/api/auth/register", { username: "weak-user", displayName: "Weak", password: "short" });
  assert.equal(weak.status, 422);
  const duplicate = await postJson("/api/auth/register", { username: "MIRA", displayName: "Another Mira", password: "another-long-password" });
  assert.equal(duplicate.status, 409);
});

test("a registered user can sign in and bad credentials do not create a session", async () => {
  const invalid = await postJson("/api/auth/login", { username: "mira", password: "wrong-password-123" });
  assert.equal(invalid.status, 401);
  const response = await postJson("/api/auth/login", { username: "MIRA", password: "more-focus-in-2026" });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.user.username, "mira");
  assert.match(response.headers.get("set-cookie"), /^daymark_session=[A-Za-z0-9_-]+; HttpOnly; Secure; SameSite=Lax/);
});

test("logout requires the session CSRF token and revokes the cookie session", async () => {
  const login = await postJson("/api/auth/login", { username: "mira", password: "more-focus-in-2026" });
  const cookie = login.headers.get("set-cookie").split(";", 1)[0];
  const body = await login.json();
  assert.equal((await postJson("/api/auth/logout", {}, { Cookie: cookie })).status, 403);
  const logout = await postJson("/api/auth/logout", {}, { Cookie: cookie, "x-csrf-token": body.csrfToken });
  assert.equal(logout.status, 200);
  const me = await fetch(`${baseUrl}/api/me`, { headers: { Cookie: cookie } });
  assert.equal(me.status, 401);
});

test("tasks are scoped to their account and support secure create and list", async () => {
  const owner = await createTestAccount("task-owner");
  const other = await createTestAccount("task-other");
  const date = new Date().toISOString().slice(0, 10);
  const created = await accountPost(owner, "/api/tasks", {
    title: "Review the trading plan",
    dueDate: date,
    estimateMinutes: 25,
    priority: "high",
  });
  assert.equal(created.status, 201);
  const task = await created.json();
  assert.equal(task.title, "Review the trading plan");
  assert.equal(task.status, "open");
  const listResponse = await fetch(`${baseUrl}/api/tasks?date=${date}`, { headers: { Cookie: owner.cookie } });
  assert.equal(listResponse.status, 200);
  assert.deepEqual((await listResponse.json()).map(({ id, title, status }) => ({ id, title, status })), [
    { id: task.id, title: "Review the trading plan", status: "open" },
  ]);
  const isolated = await fetch(`${baseUrl}/api/tasks?date=${date}`, { headers: { Cookie: other.cookie } });
  assert.deepEqual(await isolated.json(), []);
});

test("tasks can be completed and deleted without crossing account boundaries", async () => {
  const owner = await createTestAccount("task-editor");
  const stranger = await createTestAccount("task-stranger");
  const created = await accountPost(owner, "/api/tasks", { title: "Read for twenty minutes", dueDate: new Date().toISOString().slice(0, 10), estimateMinutes: 20 });
  const task = await created.json();
  const strangerPatch = await accountRequest(stranger, `/api/tasks/${task.id}`, "PATCH", { status: "done" });
  assert.equal(strangerPatch.status, 404);
  const completed = await accountRequest(owner, `/api/tasks/${task.id}`, "PATCH", { status: "done" });
  assert.equal(completed.status, 200);
  assert.equal((await completed.json()).status, "done");
  const deleted = await accountRequest(owner, `/api/tasks/${task.id}`, "DELETE");
  assert.equal(deleted.status, 200);
  assert.deepEqual(await (await accountRequest(owner, `/api/tasks?date=${new Date().toISOString().slice(0, 10)}`)).json(), []);
});

test("time entries are private, authenticated, and recorded to the requested day", async () => {
  const owner = await createTestAccount("time-owner");
  const other = await createTestAccount("time-other");
  const date = new Date().toISOString().slice(0, 10);
  const payload = { label: "Deep work", category: "focus", date, minutes: 42 };
  assert.equal((await postJson("/api/time-entries", payload)).status, 401);
  const saved = await accountPost(owner, "/api/time-entries", payload);
  assert.equal(saved.status, 201);
  const entry = await saved.json();
  assert.equal(entry.minutes, 42);
  assert.equal(entry.label, "Deep work");
  assert.equal(entry.category, "focus");
  const list = await fetch(`${baseUrl}/api/time-entries?date=${date}`, { headers: { Cookie: owner.cookie } });
  assert.deepEqual((await list.json()).map(({ label, minutes }) => ({ label, minutes })), [{ label: "Deep work", minutes: 42 }]);
  const otherList = await fetch(`${baseUrl}/api/time-entries?date=${date}`, { headers: { Cookie: other.cookie } });
  assert.deepEqual(await otherList.json(), []);
});

test("habit check-ins are private and idempotent for each day", async () => {
  const owner = await createTestAccount("habit-owner");
  const other = await createTestAccount("habit-other");
  const date = new Date().toISOString().slice(0, 10);
  const created = await accountPost(owner, "/api/goals", { title: "Read before bed", kind: "habit", target: "20 minutes" });
  assert.equal(created.status, 201);
  const goal = await created.json();
  const stranger = await accountPost(other, `/api/goals/${goal.id}/checkins`, { date });
  assert.equal(stranger.status, 404);
  const first = await accountPost(owner, `/api/goals/${goal.id}/checkins`, { date });
  assert.equal(first.status, 200);
  const second = await accountPost(owner, `/api/goals/${goal.id}/checkins`, { date });
  assert.equal(second.status, 200);
  const list = await fetch(`${baseUrl}/api/goals?date=${date}`, { headers: { Cookie: owner.cookie } });
  const goals = await list.json();
  assert.equal(goals.length, 1);
  assert.equal(goals[0].checkedIn, true);
  assert.equal(goals[0].title, "Read before bed");
  assert.ok(goals[0].history.some((day) => day.date === date && day.checked), "the habit card has a date-indexed consistency grid");
  assert.equal(goals[0].history.length, 28, "the card has four full weeks of genuine saved check-ins");
  const uncheck = await accountRequest(owner, `/api/goals/${goal.id}/checkins?date=${date}`, "DELETE");
  assert.equal(uncheck.status, 200);
  assert.equal((await (await fetch(`${baseUrl}/api/goals?date=${date}`, { headers: { Cookie: owner.cookie } })).json())[0].checkedIn, false);
  const notes = await accountPost(owner, `/api/goals/${goal.id}/notes`, { date, note: "Keep the book nearby so the habit stays easy." });
  assert.equal(notes.status, 201);
  const note = await notes.json();
  const noteList = await fetch(`${baseUrl}/api/goals/${goal.id}/notes?date=${date}`, { headers: { Cookie: owner.cookie } });
  assert.equal((await noteList.json())[0].note, "Keep the book nearby so the habit stays easy.");
  const otherNotes = await fetch(`${baseUrl}/api/goals/${goal.id}/notes?date=${date}`, { headers: { Cookie: other.cookie } });
  assert.equal(otherNotes.status, 404);
  const removedNote = await accountRequest(owner, `/api/goals/${goal.id}/notes/${note.id}`, "DELETE");
  assert.equal(removedNote.status, 200);
});

test("trade records are private, validated, and preserve the trader's plan-review fields", async () => {
  const owner = await createTestAccount("trade-owner");
  const other = await createTestAccount("trade-other");
  const date = new Date().toISOString().slice(0, 10);
  const payload = {
    date,
    instrument: "eurusd",
    setup: "London breakout",
    side: "long",
    result: "win",
    resultAmount: 125.5,
    notes: "Entered after retest.",
    followedPlan: true,
  };
  assert.equal((await postJson("/api/trades", payload)).status, 401);
  const created = await accountPost(owner, "/api/trades", payload);
  assert.equal(created.status, 201);
  const trade = await created.json();
  assert.equal(trade.instrument, "EURUSD");
  assert.equal(trade.resultAmount, 125.5);
  assert.equal(trade.followedPlan, true);
  assert.equal(trade.notes, "Entered after retest.");
  assert.equal((await accountPost(owner, "/api/trades", { ...payload, side: "sideways" })).status, 422);
  const ownerTrades = await fetch(`${baseUrl}/api/trades?date=${date}`, { headers: { Cookie: owner.cookie } });
  assert.deepEqual((await ownerTrades.json()).map(({ instrument, result, followedPlan }) => ({ instrument, result, followedPlan })), [
    { instrument: "EURUSD", result: "win", followedPlan: true },
  ]);
  const otherTrades = await fetch(`${baseUrl}/api/trades?date=${date}`, { headers: { Cookie: other.cookie } });
  assert.deepEqual(await otherTrades.json(), []);
  assert.equal((await accountRequest(other, `/api/trades/${trade.id}`, "DELETE")).status, 404);
});

test("daily reflections are private, date-scoped, and can be updated without duplicating rows", async () => {
  const owner = await createTestAccount("reflection-owner");
  const other = await createTestAccount("reflection-other");
  const date = new Date().toISOString().slice(0, 10);
  const first = await accountPost(owner, "/api/reflections", {
    date,
    win: "Protected two focus blocks.",
    improve: "Close market tabs after the session.",
    tomorrow: "Plan the top three tasks.",
  });
  assert.equal(first.status, 201);
  const updated = await accountPost(owner, "/api/reflections", {
    date,
    win: "Finished the plan.",
    improve: "Take proper screen breaks.",
    tomorrow: "Review the checklist.",
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).win, "Finished the plan.");
  const saved = await fetch(`${baseUrl}/api/reflections?date=${date}`, { headers: { Cookie: owner.cookie } });
  assert.equal((await saved.json()).tomorrow, "Review the checklist.");
  const privateReflection = await fetch(`${baseUrl}/api/reflections?date=${date}`, { headers: { Cookie: other.cookie } });
  assert.equal(privateReflection.status, 200);
  assert.equal((await privateReflection.json()).win, "");
  assert.equal((await postJson("/api/reflections", { date, win: "unauthenticated" })).status, 401);
});

test("account analytics return accurate, date-bounded seven-day personal totals", async () => {
  const owner = await createTestAccount("insights-owner");
  const guest = await createTestAccount("insights-guest");
  const date = new Date().toISOString().slice(0, 10);
  const createdTask = await accountPost(owner, "/api/tasks", { title: "Track a measured practice", dueDate: date, estimateMinutes: 20 });
  const task = await createdTask.json();
  await accountRequest(owner, `/api/tasks/${task.id}`, "PATCH", { status: "done" });
  await accountPost(owner, "/api/time-entries", { date, label: "Protected concentration", category: "focus", minutes: 37 });
  const goal = await accountPost(owner, "/api/goals", { title: "Check the plan", kind: "habit", target: "Each morning" });
  await accountPost(owner, `/api/goals/${(await goal.json()).id}/checkins`, { date });
  await accountPost(owner, "/api/trades", {
    date, instrument: "ES", setup: "Written checklist", side: "long", result: "win", resultAmount: 63, followedPlan: true, notes: "Test trade.",
  });
  const summary = await fetch(`${baseUrl}/api/insights?date=${date}`, { headers: { Cookie: owner.cookie } });
  assert.equal(summary.status, 200);
  const body = await summary.json();
  assert.equal(body.days.length, 7);
  assert.equal(body.days.at(-1).date, date);
  assert.deepEqual(body.days.at(-1).tasks, { total: 1, completed: 1 });
  assert.equal(body.days.at(-1).focusMinutes, 37);
  assert.equal(body.days.at(-1).habitsCompleted, 1);
  assert.deepEqual(body.days.at(-1).trades, { total: 1, wins: 1, net: 63, followedPlan: 1 });
  const isolated = await fetch(`${baseUrl}/api/insights?date=${date}`, { headers: { Cookie: guest.cookie } });
  assert.equal((await isolated.json()).days.at(-1).tasks.total, 0);
});

test("the public app shell and client assets are served with restrictive browser headers", async () => {
  const page = await fetch(`${baseUrl}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-security-policy"), /script-src 'self'/);
  assert.match(await page.text(), /id="auth-form"/);
  const script = await fetch(`${baseUrl}/app.js`);
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type"), /javascript/);
  assert.match(await script.text(), /api\/auth\/login/);
  const css = await fetch(`${baseUrl}/styles.css`);
  assert.equal(css.status, 200);
  assert.match(css.headers.get("content-type"), /text\/css/);
  const font = await fetch(`${baseUrl}/fonts/vazirmatn-arabic-wght-normal.woff2`);
  assert.equal(font.status, 200);
  assert.match(font.headers.get("content-type"), /font\/woff2/);
  const theme = await fetch(`${baseUrl}/theme-light.css`);
  assert.equal(theme.status, 200);
  assert.match(theme.headers.get("content-type"), /text\/css/);
});
