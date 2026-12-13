// Scheduled jobs on the VPS (docs/deploy.md). Runs in its own small container and calls the web
// service over the internal network, with the same CRON_SECRET the web service checks.
//   approval-reminders  every 15 minutes
//   daily               every hour at :05 (covers just after midnight Bangkok and Monday 08:00+)
// Times are UTC, as on Render.
const target = process.env.TARGET_URL || "http://web:10000";
const secret = process.env.CRON_SECRET;
if (!secret || secret.length < 32) {
  console.error("[scheduler] CRON_SECRET (32+ characters) is not set; nothing will run");
  process.exit(1);
}

const running = new Set();
async function run(job) {
  if (running.has(job)) return console.warn(`[scheduler] ${job}: previous run still going, skipped`);
  running.add(job);
  const started = Date.now();
  try {
    const res = await fetch(`${target}/api/cron/${job}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(10 * 60_000),
    });
    const body = (await res.text()).slice(0, 300);
    console.log(`[scheduler] ${new Date().toISOString()} ${job}: HTTP ${res.status} in ${Date.now() - started} ms ${body}`);
  } catch (e) {
    console.error(`[scheduler] ${new Date().toISOString()} ${job}: failed`, e?.message ?? e);
  } finally {
    running.delete(job);
  }
}

function tick() {
  const now = new Date();
  const m = now.getUTCMinutes();
  if (m % 15 === 0) void run("approval-reminders");
  if (m === 5) void run("daily");
  // wake at the start of the next minute
  setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
}
console.log(`[scheduler] started, target ${target}`);
setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => process.exit(0));
