const fs = require("fs");
const regular = process.argv.includes("--regular");

const DAYS = 730; // 2 full years
const START_DATE = new Date(Date.UTC(2024, 0, 1));
const rows = ["Date,LeadsCreated,ClosedWonRevenue,QuarterLabel"];

// Deterministic pseudo-random helper (Mulberry32) so tests stay reproducible
function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(42);

for (let d = 0; d < DAYS; d++) {
  const current = new Date(START_DATE.getTime() + d * 86_400_000);
  const isoDate = current.toISOString().slice(0, 10);
  const dayOfWeek = current.getUTCDay(); // 0 = Sun, 6 = Sat
  const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;

  // Simulate occasional missing holiday/outage rows (~3% sparse gaps)
  if (rand() < 0.03 && !regular) continue;

  // 1. Weekly cycle (7d): strong Tue-Thu peak, sharp weekend drop
  const weeklyWave = Math.sin((2 * Math.PI * d) / 7);
  const weekendFactor = isWeekend ? 0.22 : 1.0;

  // 2. Monthly cycle (~30.44d): end-of-month pipeline surge
  const monthlyWave = Math.sin((2 * Math.PI * d) / 30.4375 - Math.PI / 2);

  // 3. Quarterly cycle (~91.25d): end-of-quarter enterprise deal push
  const quarterlyWave = Math.sin((2 * Math.PI * d) / 91.25 - Math.PI / 2);

  // Slow linear growth trend + random noise
  const trend = 1 + (d / DAYS) * 0.45;
  const noise = 0.85 + rand() * 0.3;

  const rawLeads =
    (45 + 18 * weeklyWave + 12 * monthlyWave) * weekendFactor * trend * noise;
  const leadsCreated = Math.max(0, Math.round(rawLeads));

  const rawRevenue =
    (12000 + 3500 * weeklyWave + 5500 * monthlyWave + 8000 * quarterlyWave) *
    (isWeekend ? 0.15 : 1.0) *
    trend *
    noise;
  const closedWonRevenue = Math.max(0, Math.round(rawRevenue * 100) / 100);

  const q = Math.floor(current.getUTCMonth() / 3) + 1;
  rows.push(
    `${isoDate},${leadsCreated},${closedWonRevenue},Q${q}-${current.getUTCFullYear()}`,
  );
}

const output = regular ? "sample-crm-regular.csv" : "sample-crm.csv";
fs.writeFileSync(output, rows.join("\n"), "utf8");
console.log(`Generated ${output} with ${rows.length - 1} rows.`);
