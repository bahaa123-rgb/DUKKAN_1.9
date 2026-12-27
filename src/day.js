// Calendar day / hour of a timestamp in a given time zone, memoised.
// Intl formatting is far too slow to repeat for every sale on every report. Offsets only ever change on
// whole minutes, so results are cached per UTC minute.
const MAX_ENTRIES = 300_000;
const zones = new Map();
let systemZone = '';

export const systemTimeZone = () => (systemZone ||= Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');

function zoneFor(timeZone) {
  let z = zones.get(timeZone);
  if (!z) {
    z = {
      day: new Intl.DateTimeFormat('en-CA', { timeZone }),
      hour: new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hourCycle: 'h23' }),
      days: new Map(),
      hours: new Map(),
    };
    zones.set(timeZone, z);
  }
  return z;
}

function lookup(cache, format, value) {
  const iso = typeof value === 'string' && value[10] === 'T' && value.endsWith('Z') ? value : new Date(value).toISOString();
  const key = iso.slice(0, 16);
  let out = cache.get(key);
  if (out === undefined) {
    out = format.format(new Date(iso));
    if (cache.size >= MAX_ENTRIES) cache.clear();
    cache.set(key, out);
  }
  return out;
}

export function dayIn(timeZone, value) {
  const z = zoneFor(timeZone);
  return lookup(z.days, z.day, value);
}

export function hourIn(timeZone, value) {
  const z = zoneFor(timeZone);
  return Number(lookup(z.hours, z.hour, value));
}
