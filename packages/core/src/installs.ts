/**
 * Install planning rules (pure, tested). Dates are local calendar dates as YYYY-MM-DD.
 *  - earliest install = day the deposit was paid + supplier lead time + buffer, moved to the next weekday
 *  - crew = an active crew whose skills match the job, with the fewest installs that week (ties: list order)
 */
export function addDays(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function nextWeekday(ymd: string): string {
  let d = ymd;
  for (;;) {
    const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (dow !== 0 && dow !== 6) return d;
    d = addDays(d, 1);
  }
}

export function earliestInstall(paidOn: string, leadDays: number, bufferDays: number): string {
  return nextWeekday(addDays(paidOn, Math.max(0, leadDays) + Math.max(0, bufferDays)));
}

/**
 * The install date: the start date the customer agreed to on the estimate, when materials can be in by
 * then (on or after the earliest date). If that date is too soon, or there isn't one, the earliest date.
 * A weekend start date moves to the next weekday. `moved` says the agreed date couldn't be kept.
 */
export function installDate(agreed: string | null | undefined, earliest: string): { date: string; moved: boolean } {
  if (!agreed || !/^\d{4}-\d{2}-\d{2}$/.test(agreed)) return { date: earliest, moved: false };
  const day = nextWeekday(agreed);
  return day >= earliest ? { date: day, moved: false } : { date: earliest, moved: true };
}

/** Monday of the week a date falls in. */
export function weekOf(ymd: string): string {
  const dow = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return addDays(ymd, dow === 0 ? -6 : 1 - dow);
}

export interface CrewInfo { id: number; name: string; skills: string[] }

/** Skill tags that appear in the job's text (descriptions, notes). Case-insensitive, whole words, simple plurals. */
export function matchingSkills(skills: string[], jobText: string): string[] {
  const text = ` ${jobText.toLowerCase().replace(/[^a-z0-9]+/g, " ")} `;
  return skills.filter((s) => {
    const w = s.toLowerCase().trim().replace(/[^a-z0-9]+/g, " ");
    return w && (text.includes(` ${w} `) || text.includes(` ${w}s `) || text.includes(` ${w}es `));
  });
}

/**
 * Pick the crew: those with a skill the job mentions (if any crew matches), else every crew;
 * then the one with the fewest installs booked in that week.
 */
export function pickCrew(crews: CrewInfo[], jobText: string, installsThatWeek: Map<number, number>): CrewInfo | null {
  if (!crews.length) return null;
  const skilled = crews.filter((c) => matchingSkills(c.skills, jobText).length > 0);
  const pool = skilled.length ? skilled : crews;
  return pool.reduce((best, c) => ((installsThatWeek.get(c.id) ?? 0) < (installsThatWeek.get(best.id) ?? 0) ? c : best), pool[0]);
}

/**
 * The date a customer picks to have the work done. Must be a real weekday, on or after the earliest date the
 * materials allow (and not in the past), and within a year. `earliest` already includes the lead time and buffer.
 */
export function validInstallPick(pick: unknown, earliest: string, today: string): { ok: true; date: string } | { ok: false; error: string } {
  if (typeof pick !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(pick) || Number.isNaN(Date.parse(`${pick}T12:00:00Z`)))
    return { ok: false, error: "Pick a date." };
  if (nextWeekday(pick) !== pick) return { ok: false, error: "Pick a weekday." };
  const min = earliest > today ? earliest : today;
  if (pick < min) return { ok: false, error: "That date is too soon for your materials. Pick a later one." };
  if (pick > addDays(today, 365)) return { ok: false, error: "Pick a date within the next year." };
  return { ok: true, date: pick };
}
