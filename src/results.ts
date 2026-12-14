// The results: the top 3 station switcher (chips) and the right panel with
// the chosen station, its longest and total trip, the arrival gap, and one
// row per friend.
//
// Shown minutes are whole numbers. The longest, total and gap in the panel
// come from the rounded minutes each row shows, so the numbers on screen add
// up. The ranking itself uses the 0.1-min values.
import { changesText, formatMinutes, lineLabel, stopsText } from './lib/format';
import type { FriendRoute, Meeting, Rule } from './lib/meet';
import type { Station } from './lib/types';
import { codePills } from './picker';

export interface TripRow {
  /** Position in the friends list: trip-<index>. */
  index: number;
  name: string;
  color: string;
  start: Station;
  route: FriendRoute;
}

/** The whole-minute figures shown for one station. */
export function shownFigures(minutes: readonly number[]): { longest: number; total: number; gap: number } {
  const whole = minutes.map((m) => Math.round(m));
  const longest = Math.max(...whole);
  return { longest, total: whole.reduce((a, b) => a + b, 0), gap: longest - Math.min(...whole) };
}

/** Fill the chips: one per station in the top 3, the chosen one selected. */
export function renderChoices(
  el: HTMLElement,
  top: readonly Meeting[],
  chosen: number,
  rule: Rule,
  nameOf: (id: string) => string,
): HTMLButtonElement[] {
  const buttons = top.map((m, k) => {
    const fig = shownFigures(m.minutes);
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.id = `choice-${k}`;
    b.dataset.testid = `choice-${k}`;
    b.dataset.index = String(k);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-controls', 'results');
    b.setAttribute('aria-selected', String(k === chosen));
    b.tabIndex = k === Math.max(chosen, 0) ? 0 : -1;
    const rk = document.createElement('span');
    rk.className = 'rk';
    rk.textContent = String(k + 1);
    const name = document.createElement('b');
    name.textContent = nameOf(m.station);
    // As in the mockup, the chip shows the figure the rule keeps short.
    // Screen readers also hear which figure it is.
    const inl = document.createElement('span');
    inl.className = 'inl';
    const what = document.createElement('span');
    what.className = 'sr';
    what.textContent = rule === 'max' ? 'longest trip ' : 'total ';
    inl.append(what, `about ${formatMinutes(rule === 'max' ? fig.longest : fig.total)}`);
    b.append(rk, ' ', name, ' ', inl);
    return b;
  });
  el.replaceChildren(...buttons);
  return buttons;
}

export interface PanelParts {
  name: HTMLElement;
  pills: HTMLElement;
  longest: HTMLElement;
  total: HTMLElement;
  gap: HTMLElement;
  trips: HTMLElement;
}

/** Fill the results panel for the chosen station. */
export function renderPanel(
  parts: PanelParts,
  meet: Station,
  rows: readonly TripRow[],
  nameOf: (id: string) => string,
): void {
  parts.name.textContent = meet.name;
  parts.pills.replaceChildren(codePills(meet));
  const fig = shownFigures(rows.map((r) => r.route.minutes));
  setFigure(parts.longest, 'Longest trip about ', formatMinutes(fig.longest));
  setFigure(parts.total, 'Total about ', formatMinutes(fig.total));
  setFigure(parts.gap, 'Everyone arrives within about ', formatMinutes(fig.gap), ' of each other.');

  // Longest trip first, as in the mockup; equal trips keep the list order.
  const sorted = [...rows].sort((a, b) => Math.round(b.route.minutes) - Math.round(a.route.minutes) || a.index - b.index);
  parts.trips.replaceChildren(
    ...sorted.map((r) => {
      const mins = Math.round(r.route.minutes);
      const li = document.createElement('li');
      li.className = 'trip';
      li.dataset.testid = `trip-${r.index}`;
      li.style.setProperty('--c', r.color);

      const head = document.createElement('div');
      head.className = 'h';
      const who = document.createElement('span');
      who.className = 'who';
      const dot = document.createElement('i');
      dot.className = 'dot';
      dot.setAttribute('aria-hidden', 'true');
      const b = document.createElement('b');
      b.textContent = r.name;
      who.append(dot, b, ` from ${r.start.name}`);
      if (fig.gap > 0 && mins === fig.longest) {
        li.classList.add('longest');
        const tag = document.createElement('span');
        tag.className = 'tag-longest';
        tag.textContent = 'longest';
        who.append(' ', tag);
      }

      const m = document.createElement('span');
      m.className = 'm';
      m.dataset.testid = `trip-minutes-${r.index}`;
      if (r.route.legs.length === 0) {
        m.classList.add('here');
        m.textContent = "0 min · you're here";
      } else {
        const n = document.createElement('strong');
        n.textContent = String(mins);
        m.append('about ', n, ' min');
      }
      head.append(who, m);

      const how = document.createElement('p');
      how.className = 'how';
      how.textContent = describe(r.route, meet, nameOf);

      const bar = document.createElement('div');
      bar.className = 'bar';
      bar.setAttribute('aria-hidden', 'true');
      const fill = document.createElement('i');
      fill.style.width = `${fig.longest ? (100 * mins) / fig.longest : 0}%`;
      bar.append(fill);

      li.append(head, how, bar);
      return li;
    }),
  );
}

/** "EWL to Bugis, then DTL to Little India · 9 stops · 1 change". */
export function describe(route: FriendRoute, meet: Station, nameOf: (id: string) => string): string {
  if (route.legs.length === 0) return `Starts at ${meet.name}.`;
  const legs = route.legs.map((l) => `${lineLabel(l.line)} to ${nameOf(l.stations[l.stations.length - 1])}`).join(', then ');
  return `${legs} · ${stopsText(route.stops)} · ${changesText(route.changes)}`;
}

function setFigure(el: HTMLElement, before: string, value: string, after = ''): void {
  const b = document.createElement('b');
  b.textContent = value;
  el.replaceChildren(before, b, after);
}
