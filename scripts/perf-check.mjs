// Response-time check for the main pages and API endpoints.
//
//   node scripts/perf-check.mjs http://localhost:3200 [rounds]
//
// The target must allow the development login (APP_ENV=test,
// ENABLE_DEV_LOGIN=true): the script signs in a throwaway user, creates a
// family with some data, then requests every URL `rounds` times and prints
// p50/p95/max in milliseconds. Never run it against production.
const baseUrl = process.argv[2] ?? "http://localhost:3200";
const rounds = Number(process.argv[3] ?? 20);
const origin = new URL(baseUrl).origin;
let cookie = "";

async function call(path, { method = "GET", body, headers = {} } = {}) {
  const response = await fetch(new URL(path, baseUrl), {
    method,
    redirect: "manual",
    headers: {
      origin,
      cookie,
      ...(body ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const setCookie = response.headers.getSetCookie?.() ?? [];
  for (const value of setCookie) {
    const pair = value.split(";")[0];
    if (pair.includes("session")) cookie = pair;
  }
  const text = await response.text();
  if (response.status >= 400) throw new Error(`${method} ${path} → ${response.status}: ${text}`);
  return text ? JSON.parse(text.startsWith("{") ? text : "{}") : {};
}

await call("/api/v1/auth/dev-login", {
  method: "POST",
  body: { name: `Perf ${Date.now().toString(36)}` },
});
const family = await call("/api/v1/families", { method: "POST", body: { name: "Perf" } });
const familyId = family.data.id;
const api = `/api/v1/families/${familyId}`;
const list = await call(`${api}/shopping-lists`, { method: "POST", body: { title: "Продукты" } });
for (let i = 0; i < 30; i++) {
  await call(`/api/v1/shopping-lists/${list.data.id}/items`, {
    method: "POST",
    body: { name: `Товар ${i}` },
  });
  await call(`${api}/tasks`, { method: "POST", body: { title: `Задача ${i}` } });
}
const month = new Date().toISOString().slice(0, 7);

const targets = [
  ["page /", "/"],
  ["page /shopping", "/shopping"],
  ["page /tasks", "/tasks"],
  ["page /calendar", "/calendar"],
  ["page /finance", "/finance"],
  ["api health", "/api/v1/health"],
  ["api shopping list", `/api/v1/shopping-lists/${list.data.id}`],
  ["api tasks", `${api}/tasks`],
  ["api inventory", `${api}/inventory`],
  ["api finance", `${api}/finance?month=${month}`],
  ["api activity", `${api}/activity`],
];

const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
console.log(
  `${"target".padEnd(22)} ${"p50".padStart(6)} ${"p95".padStart(6)} ${"max".padStart(6)}`,
);
for (const [label, path] of targets) {
  const times = [];
  await call(path); // warm-up
  for (let i = 0; i < rounds; i++) {
    const started = performance.now();
    await call(path);
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  const row = [percentile(times, 0.5), percentile(times, 0.95), times.at(-1)].map((ms) =>
    ms.toFixed(0).padStart(6),
  );
  console.log(`${label.padEnd(22)} ${row.join(" ")}`);
}
