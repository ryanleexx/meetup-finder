// The finder: the friends list and the fairness rule in the left panel, and
// Find, which ranks every station on the real network and shows the top 3
// with each friend's route.
import L from 'leaflet';
import { displayName, findBlocker, friendColor, type Friend } from './lib/friends';
import { rankMeetings, routeFor, shapeIndex, type Meeting, type Rule, type ShapeIndex } from './lib/meet';
import { buildNetworkGraph, travelFrom, type Travel } from './lib/network-graph';
import { loadNetwork } from './lib/network-data';
import { loadStations } from './lib/stations';
import type { Graph, Station } from './lib/types';
import { createFoodList } from './food-list';
import { createPicker, type Picker } from './picker';
import { renderChoices, renderPanel, type PanelParts, type TripRow } from './results';
import { createRoutesLayer, type DrawnFriend } from './routes-layer';

const RULE_HINTS: Record<Rule, string> = {
  max: 'Nobody travels much longer than the others. Close calls go to the station where everyone arrives closest together.',
  sum: 'The group travels the fewest minutes in total, even if one person travels longer.',
};

interface Network {
  graph: Graph;
  shapes: ShapeIndex;
}

interface Shown {
  /** Friends with a station when Find was pressed, with their travel minutes. */
  going: { slot: number; stationId: string; travel: Travel }[];
  /** Top 3 stations for the current rule. */
  top: Meeting[];
  /** Index into top of the station on show, or -1 for a station picked by hand. */
  chosen: number;
  /** The station picked by hand from the full list, if any. */
  own: Meeting | null;
  /** Slots and stations at that time, to tell when the result is out of date. */
  key: string;
  shapes: ShapeIndex;
}

/** What the share link needs from the finder. */
export interface Finder {
  picker: Picker;
  /** Resolves once the station list has loaded. */
  stationsReady: Promise<readonly Station[]>;
  rule(): Rule;
  setRule(rule: Rule): void;
  /** Id of the station on show, or null when there is no result. */
  chosen(): string | null;
  /** Show this station: one of the top 3, or any other station anyone can reach. */
  chooseStation(id: string): void;
  /** Run Find. Resolves once the result is on show, or once Find gave up. */
  find(): Promise<void>;
  /** Call after every change to the friends, the rule or the station on show. */
  onChange(listener: () => void): void;
}

export function setUpFinder(map: L.Map): Finder {
  const form = document.getElementById('finder') as HTMLFormElement | null;
  const choicesEl = document.getElementById('choices');
  const result = document.getElementById('results');
  if (!form || !choicesEl || !result) throw new Error('#finder, #choices or #results missing');
  const findBtn = form.querySelector<HTMLButtonElement>('[data-testid="find"]')!;
  const reason = form.querySelector<HTMLElement>('[data-testid="find-reason"]')!;
  const error = form.querySelector<HTMLElement>('[data-testid="find-error"]')!;
  const ruleBtns = [...form.querySelectorAll<HTMLButtonElement>('[data-rule]')];
  const ruleHint = form.querySelector<HTMLElement>('[data-testid="rule-hint"]')!;
  const parts: PanelParts = {
    name: result.querySelector('[data-testid="meet-station"]')!,
    pills: result.querySelector('.res-pills')!,
    longest: result.querySelector('[data-testid="longest"]')!,
    total: result.querySelector('[data-testid="total"]')!,
    gap: result.querySelector('[data-testid="arrival-gap"]')!,
    trips: result.querySelector('[data-testid="trips"]')!,
  };
  const otherSel = result.querySelector<HTMLSelectElement>('[data-testid="other-station"]')!;
  const layer = createRoutesLayer(map);
  const food = createFoodList();

  let byId = new Map<string, Station>();
  let rule: Rule = 'max';
  let shown: Shown | null = null;
  const listeners: (() => void)[] = [];
  const changed = () => listeners.forEach((listener) => listener());
  const picker = createPicker(form, update);
  update();

  const stationsReady = loadStations().then((list) => {
    byId = new Map(list.map((s) => [s.id, s]));
    picker.setStations(list);
    const seen = new Set<string>();
    const opts = [...list]
      .sort((a, b) => a.name.localeCompare(b.name))
      .filter((s) => !seen.has(s.name) && seen.add(s.name))
      .map((s) => new Option(s.name, s.id));
    otherSel.replaceChildren(...opts);
  });
  stationsReady.catch(() => showError('Could not load the station list. Reload the page to try again.'));
  // Load the network once and build its graph once.
  const networkReady: Promise<Network> = loadNetwork().then((net) => {
    layer.showNetwork(net);
    return { graph: buildNetworkGraph(net), shapes: shapeIndex(net.edges) };
  });
  networkReady.catch(() => {});

  /** Runs after every change to the friends list. */
  function update(): void {
    const friends = picker.friends();
    const blocked = findBlocker(friends);
    findBtn.disabled = blocked !== null;
    reason.textContent = blocked ?? '';
    reason.hidden = blocked === null;
    if (shown && shown.key !== keyOf(friends)) clearResult();
    else if (shown) show(false, false); // a name changed
    if (!shown) error.hidden = true;
    changed();
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void find();
  });

  function find(): Promise<void> {
    const friends = picker.friends();
    if (findBlocker(friends)) return Promise.resolve();
    clearResult();
    const key = keyOf(friends);
    return Promise.all([networkReady, stationsReady]).then(
      ([net]) => {
        // The friends may have changed while the data loaded.
        if (keyOf(picker.friends()) !== key) return;
        const going = friends
          .filter((f): f is Friend & { stationId: string } => f.stationId !== null)
          .map((f) => ({ slot: f.slot, stationId: f.stationId, travel: travelFrom(net.graph, f.stationId) }));
        const top = rank(going.map((g) => g.travel));
        if (top.length === 0) return showError('No station can be reached from every start.');
        shown = { going, top, chosen: 0, own: null, key, shapes: net.shapes };
        show(true);
        // On phones the map sits above the panel: bring the switcher and map into view.
        if (getComputedStyle(choicesEl!).position !== 'fixed') choicesEl!.scrollIntoView({ block: 'start' });
      },
      () => showError('Could not load the train network. Reload the page to try again.'),
    );
  }

  for (const btn of ruleBtns) btn.addEventListener('click', () => setRule(btn.dataset.rule as Rule));

  function setRule(next: Rule): void {
    if (next === rule) return;
    rule = next;
    for (const b of ruleBtns) b.setAttribute('aria-pressed', String(b.dataset.rule === rule));
    ruleHint.textContent = RULE_HINTS[rule];
    if (shown) {
      shown.top = rank(shown.going.map((g) => g.travel));
      shown.chosen = 0;
      shown.own = null;
      show(true);
    }
    changed();
  }

  choicesEl.addEventListener('click', (e) => {
    const chip = (e.target as Element).closest<HTMLButtonElement>('[role="tab"]');
    if (chip && shown) choose(Number(chip.dataset.index), false);
  });
  otherSel.addEventListener('change', () => pickStation(otherSel.value));
  choicesEl.addEventListener('keydown', (e) => {
    if (!shown) return;
    const n = shown.top.length;
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (e.key === 'Home' || e.key === 'End' || step) {
      e.preventDefault();
      choose(e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (Math.max(shown.chosen, 0) + step + n) % n, true);
    }
  });

  function choose(k: number, focus: boolean): void {
    if (!shown || k === shown.chosen) return;
    shown.chosen = k;
    shown.own = null;
    show(true);
    if (focus) choicesEl!.querySelector<HTMLElement>(`#choice-${k}`)?.focus();
  }

  /** Show any station: a top 3 chip if it is one, otherwise the hand-picked one. */
  function pickStation(id: string): void {
    if (!shown || !byId.has(id)) return;
    const k = shown.top.findIndex((m) => m.station === id);
    if (k >= 0) return choose(k, false);
    const [own] = rankMeetings(
      shown.going.map((g) => g.travel.minutes),
      { rule, limit: 1, candidates: [id] },
    );
    if (!own) return; // someone can't reach it
    shown.own = own;
    shown.chosen = -1;
    show(true);
  }

  function rank(travels: readonly Travel[]): Meeting[] {
    return rankMeetings(
      travels.map((t) => t.minutes),
      { rule, limit: 3, candidates: [...byId.keys()] },
    );
  }

  /** Render the chips, the panel and the map for the chosen station. */
  function show(animate: boolean, fit = true): void {
    if (!shown) return;
    const s = shown;
    const friends = picker.friends();
    const bySlot = new Map(friends.map((f, i) => [f.slot, { f, i }]));
    const meeting = s.chosen >= 0 ? s.top[s.chosen] : s.own!;
    const meet = byId.get(meeting.station)!;
    const rows: (TripRow & DrawnFriend)[] = s.going.map((g) => {
      const { f, i } = bySlot.get(g.slot)!;
      return {
        index: i,
        name: displayName(f),
        color: friendColor(f),
        start: byId.get(g.stationId)!,
        route: routeFor(g.travel, meet.id, s.shapes)!,
      };
    });
    const nameOf = (id: string) => byId.get(id)?.name ?? id;

    renderChoices(choicesEl!, s.top, s.chosen, rule, nameOf);
    renderPanel(parts, meet, rows, nameOf);
    otherSel.value = meet.id;
    choicesEl!.hidden = false;
    result!.hidden = false;
    food.show(meet); // before the fit below, which keeps the routes clear of it

    layer.draw(
      {
        meet,
        friends: rows,
        others: s.top.flatMap((m, k) => (k === s.chosen ? [] : [{ place: k + 1, station: byId.get(m.station)! }])),
      },
      { animate, fitPadding: fit ? fitPadding() : null },
    );
    changed();
  }

  /** Keep the routes clear of the panels and the switcher. */
  function fitPadding(): { topLeft: L.PointExpression; bottomRight: L.PointExpression } {
    const mapBox = map.getContainer().getBoundingClientRect();
    if (getComputedStyle(form!).position !== 'fixed') return { topLeft: [28, 36], bottomRight: [28, 28] };
    const left = form!.getBoundingClientRect().right - mapBox.left;
    const right = mapBox.right - result!.getBoundingClientRect().left;
    const top = choicesEl!.getBoundingClientRect().bottom - mapBox.top;
    const foodBox = document.getElementById('food')?.getBoundingClientRect();
    const bottom = foodBox && foodBox.height > 0 ? mapBox.bottom - foodBox.top : 0;
    return { topLeft: [left + 40, top + 40], bottomRight: [right + 40, bottom + 40] };
  }

  function clearResult(): void {
    shown = null;
    layer.clear();
    result!.hidden = true;
    food.hide();
    choicesEl!.hidden = true;
    choicesEl!.replaceChildren();
    error.hidden = true;
  }

  function showError(text: string): void {
    error.textContent = text;
    error.hidden = false;
    error.scrollIntoView({ block: 'nearest' });
  }

  return {
    picker,
    stationsReady: stationsReady.then(() => [...byId.values()]),
    rule: () => rule,
    setRule,
    chosen: () => (shown ? (shown.chosen >= 0 ? shown.top[shown.chosen].station : shown.own!.station) : null),
    chooseStation: pickStation,
    find,
    onChange: (listener) => void listeners.push(listener),
  };
}

function keyOf(friends: readonly Friend[]): string {
  return friends.map((f) => `${f.slot}:${f.stationId ?? ''}`).join(',');
}
