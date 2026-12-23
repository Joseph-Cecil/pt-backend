/** When a repeating order should next run. */
export const nextFromCadence = (
  cadence: string,
  from: Date,
  daysOfWeek: number[],
  dayOfMonth?: number,
  timeOfDay = "12:00"
) => {
  const [hh, mm] = timeOfDay.split(":").map((n) => parseInt(n, 10) || 0);
  const d = new Date(from);
  d.setSeconds(0, 0);
  d.setHours(hh, mm, 0, 0);
  if (cadence === "once") {
    if (d <= from) d.setDate(d.getDate() + 1);
    return d;
  }
  if (cadence === "weekly") {
    const target = daysOfWeek[0] ?? d.getDay();
    for (let i = 1; i <= 8; i++) {
      const cand = new Date(d.getTime() + i * 24 * 60 * 60 * 1000);
      cand.setHours(hh, mm, 0, 0);
      if (cand.getDay() === target && cand > from) return cand;
    }
  }
  if (cadence === "monthly") {
    const day = Math.min(dayOfMonth || 1, 28);
    const cand = new Date(d);
    cand.setMonth(cand.getMonth() + 1);
    cand.setDate(day);
    cand.setHours(hh, mm, 0, 0);
    return cand;
  }
  return new Date(from.getTime() + 7 * 24 * 60 * 60 * 1000);
};
