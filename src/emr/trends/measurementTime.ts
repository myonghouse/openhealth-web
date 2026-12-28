// datetime-local has no zone. Resolve the offset on the measurement day.
export function localMinute(date = new Date()) {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

export function measurementTime(minute: string) {
  const date = new Date(minute);
  // Reject normalized dates and skipped wall times at daylight-saving transitions.
  if (!Number.isFinite(date.getTime()) || localMinute(date) !== minute)
    return "";
  const offset = -date.getTimezoneOffset();
  const part = (n: number) => String(n).padStart(2, "0");
  const hours = part(Math.floor(Math.abs(offset) / 60));
  const minutes = part(Math.abs(offset) % 60);
  return minute + ":00" + (offset < 0 ? "-" : "+") + hours + ":" + minutes;
}
