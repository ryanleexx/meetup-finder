// The "near the station" panel: tabs for Food, Dessert, Drinks and Bars,
// each a row of hand-picked places with the dish to try. The Food tab can
// be filtered by cuisine. Where a station has no hand-picked food, the Food
// tab falls back to the nearest places from OpenStreetMap.
//
// Other features add their own tab with addTab, e.g. parking:
//   foodList.addTab({ id: 'parking', label: 'Parking', render(station, box) { ... } });
//
// On desktop the panel is a strip below the map; on phones a list after the
// results. It stays hidden until the first result.
import './food.css';
import { foodFor, kindLabel, walkText } from './lib/food';
import { cuisinesOf, filterPicks, picksFor, ratingText, todayText, weekText, type NearPick } from './lib/picks';
import type { PickTab } from './lib/picks';

export interface Station {
  id: string;
  name: string;
}

/** A tab another feature adds. render fills `box` for the station; it may be async. */
export interface ExtraTab {
  id: string;
  label: string;
  render(station: Station, box: HTMLElement): void | Promise<void>;
}

export interface FoodList {
  /** Show the places near this station. */
  show(station: Station): void;
  /** Hide the panel, for example when the friends change. */
  hide(): void;
  /** Add a tab after the built-in ones. */
  addTab(tab: ExtraTab): void;
}

const BUILT_IN: { id: PickTab; label: string }[] = [
  { id: 'food', label: 'Food' },
  { id: 'western', label: 'Western' },
  { id: 'fancy', label: 'Fancy' },
  { id: 'dessert', label: 'Dessert' },
  { id: 'drinks', label: 'Drinks' },
  { id: 'bars', label: 'Bars' },
];

/** Shown above the picks: how the list is ordered and what the prices mean. */
const PRICE_NOTE =
  'Nearest first. Prices are what Google reviewers say they spent per person. Sit-down restaurants may add 10% service charge and 9% GST; hawker stalls do not.';

/** Cards a phone shows before "Show more". */
const PHONE_FIRST = 5;

const EMPTY: Record<PickTab, string> = {
  food: 'No places to eat found nearby.',
  western: 'No Western picks near this station yet.',
  fancy: 'No fancy picks ($60–100 per person) near this station yet.',
  dessert: 'No dessert picks near this station yet.',
  drinks: 'No bubble tea or coffee picks near this station yet.',
  bars: 'No bar picks near this station yet.',
};

export function createFoodList(): FoodList {
  const section = document.getElementById('food');
  const heading = section?.querySelector<HTMLElement>('[data-testid="food-heading"]');
  const tabsEl = section?.querySelector<HTMLElement>('[data-testid="food-tabs"]');
  const cuisineEl = section?.querySelector<HTMLSelectElement>('[data-testid="food-cuisine"]');
  const list = section?.querySelector<HTMLElement>('[data-testid="food-list"]');
  const extraBox = section?.querySelector<HTMLElement>('[data-testid="food-extra"]');
  const msg = section?.querySelector<HTMLElement>('.food-msg');
  if (!section || !heading || !tabsEl || !cuisineEl || !list || !extraBox || !msg) {
    throw new Error('#food or its parts missing');
  }

  const extras: ExtraTab[] = [];
  let tab: string = 'food';
  let cuisine = '';
  let station: Station | null = null;
  let picks: NearPick[] = [];
  // Only the latest station's places are drawn, so a slow answer for an
  // earlier station cannot replace the current one.
  let current = '';

  // The data loads after the page and the map, when the browser is idle.
  whenIdle(() => {
    picksFor('').catch(() => {});
    foodFor('').catch(() => {});
  });

  function setMessage(text: string, testid: string | null): void {
    msg!.textContent = text;
    msg!.hidden = text === '';
    if (testid) msg!.dataset.testid = testid;
    else delete msg!.dataset.testid;
  }

  function markOverflow(): void {
    list!.toggleAttribute('data-more', list!.scrollLeft + list!.clientWidth < list!.scrollWidth - 1);
  }
  list.addEventListener('scroll', markOverflow, { passive: true });
  new ResizeObserver(markOverflow).observe(list);

  function drawTabs(): void {
    // Few stations have fancy places, so that tab only shows where there are some.
    const all = [...BUILT_IN, ...extras].filter(
      (t) => t.id !== 'fancy' || tab === 'fancy' || filterPicks(picks, 'fancy').length > 0,
    );
    tabsEl!.replaceChildren(
      ...all.map((t) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'food-tab';
        b.role = 'tab';
        b.dataset.tab = t.id;
        b.dataset.testid = `food-tab-${t.id}`;
        b.textContent = t.label;
        const count = BUILT_IN.some((x) => x.id === t.id) ? filterPicks(picks, t.id as PickTab).length : -1;
        if (count > 0) {
          const n = document.createElement('span');
          n.className = 'food-tab-n';
          n.textContent = String(count);
          b.append(n);
        }
        b.setAttribute('aria-selected', String(t.id === tab));
        b.addEventListener('click', () => {
          if (tab === t.id) return;
          tab = t.id;
          cuisine = '';
          render();
        });
        return b;
      }),
    );
  }

  function drawCuisines(): void {
    const options = tab === 'food' ? cuisinesOf(filterPicks(picks, 'food')) : [];
    cuisineEl!.hidden = options.length < 2;
    cuisineEl!.replaceChildren(
      new Option('All cuisines', ''),
      ...options.map((c) => new Option(c, c, false, c === cuisine)),
    );
    cuisineEl!.value = cuisine;
  }
  cuisineEl.addEventListener('change', () => {
    cuisine = cuisineEl.value;
    render();
  });

  function card(p: NearPick): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'food-item pick';
    li.dataset.testid = 'food-item';
    const name = document.createElement('b');
    name.dataset.testid = 'food-name';
    name.textContent = p.place.name;
    name.title = p.place.name;
    const meta = document.createElement('span');
    meta.className = 'food-meta';
    const kind = document.createElement('span');
    kind.dataset.testid = 'food-kind';
    kind.textContent = `${p.place.cuisine} · ${p.place.kind}`;
    const cost = document.createElement('span');
    cost.className = 'pick-cost';
    cost.dataset.testid = 'food-cost';
    cost.textContent = [p.place.price, p.place.cost && `${p.place.cost} pp`].filter(Boolean).join(' · ');
    cost.hidden = cost.textContent === '';
    cost.title = 'Spend per person, as Google reviewers report it';
    const walk = document.createElement('span');
    walk.dataset.testid = 'food-walk';
    walk.textContent = `${p.walkMinutes} min walk`;
    meta.append(walk, dot(), kind);
    const rating = ratingText(p.place);
    const tryEl = document.createElement('span');
    tryEl.className = 'pick-try';
    tryEl.dataset.testid = 'food-try';
    const label = document.createElement('em');
    label.textContent = 'Try ';
    tryEl.append(label, p.place.try);
    const why = document.createElement('span');
    why.className = 'pick-why';
    why.textContent = p.place.why;
    why.title = `${p.place.why} (${p.place.where})`;
    const links = document.createElement('span');
    links.className = 'pick-links';
    const maps = link(p.place.maps, rating || 'Google Maps', 'food-maps');
    if (rating) maps.classList.add('pick-rating');
    links.append(maps);
    // A Google find needs no second link to Google.
    if (p.source && p.place.src !== 'google') links.append(dot(), link(p.source.url, p.source.name, 'food-source'));
    const today = todayText(p.place);
    const hoursEl = document.createElement('span');
    hoursEl.className = 'pick-hours';
    hoursEl.dataset.testid = 'food-hours';
    hoursEl.textContent = today || 'Hours: check Google Maps';
    if (today === 'Closed today') hoursEl.classList.add('pick-closed');
    if (p.place.hours?.length) hoursEl.title = weekText(p.place);
    if (!p.place.try) tryEl.hidden = true;
    if (!p.place.why) why.hidden = true;
    li.append(name, meta, cost, hoursEl, tryEl, why, links);
    return li;
  }

  function osmCard(p: Awaited<ReturnType<typeof foodFor>>[number]): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'food-item';
    li.dataset.testid = 'food-item';
    const name = document.createElement('b');
    name.dataset.testid = 'food-name';
    name.textContent = p.name;
    name.title = p.name;
    const kind = document.createElement('span');
    kind.dataset.testid = 'food-kind';
    kind.textContent = kindLabel(p.kind);
    const walk = document.createElement('span');
    walk.dataset.testid = 'food-walk';
    walk.textContent = walkText(p.walkMinutes);
    const meta = document.createElement('span');
    meta.className = 'food-meta';
    meta.append(kind, dot(), walk);
    const links = document.createElement('span');
    links.className = 'pick-links';
    links.append(link(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name} ${p.lat},${p.lng}`)}`, 'Google Maps', 'food-maps'));
    li.append(name, meta, links);
    return li;
  }

  function render(): void {
    if (!station) return;
    const st = station;
    drawTabs();
    drawCuisines();
    const extra = extras.find((t) => t.id === tab);
    section!.dataset.tab = tab;
    if (extra) {
      list!.hidden = true;
      setMessage('', null);
      extraBox!.hidden = false;
      extraBox!.replaceChildren();
      void extra.render(st, extraBox!);
      return;
    }
    extraBox!.hidden = true;
    const shown = filterPicks(picks, tab as PickTab, cuisine);
    if (shown.length > 0 || tab !== 'food') {
      const items = shown.map(card);
      // Phones show a short list first, so the page stays tidy.
      if (items.length > PHONE_FIRST) {
        items.slice(PHONE_FIRST).forEach((li) => li.classList.add('food-later'));
        const more = document.createElement('li');
        more.className = 'food-more';
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.testid = 'food-show-all';
        b.textContent = `Show ${items.length - PHONE_FIRST} more`;
        b.addEventListener('click', () => list!.classList.add('food-all'));
        more.append(b);
        items.push(more);
      }
      list!.classList.remove('food-all');
      list!.replaceChildren(...items);
      list!.hidden = shown.length === 0;
      if (shown.length === 0) setMessage(EMPTY[tab as PickTab], 'food-empty');
      else setMessage(PRICE_NOTE, 'food-note');
      list!.scrollLeft = 0;
      markOverflow();
      return;
    }
    // No hand-picked food here: show the nearest places from OpenStreetMap.
    foodFor(st.id).then(
      (places) => {
        if (current !== st.id || tab !== 'food') return;
        list!.replaceChildren(...places.map(osmCard));
        list!.hidden = places.length === 0;
        setMessage(
          places.length === 0 ? EMPTY.food : 'No hand-picked spots here yet. These are the nearest places to eat:',
          places.length === 0 ? 'food-empty' : 'food-fallback',
        );
        list!.scrollLeft = 0;
        markOverflow();
      },
      () => setMessage('Could not load places to eat. Reload the page to try again.', 'food-error'),
    );
  }

  return {
    show(next) {
      if (next.id === current) return;
      current = next.id;
      station = next;
      heading.textContent = `Near ${next.name}`;
      section.hidden = false;
      section.setAttribute('aria-busy', 'true');
      list.hidden = false;
      setMessage('', null);
      picksFor(next.id)
        .catch(() => [] as NearPick[])
        .then((found) => {
          if (current !== next.id) return;
          section.removeAttribute('aria-busy');
          picks = found;
          if (!extras.some((t) => t.id === tab) && tab !== 'food' && filterPicks(found, tab as PickTab).length === 0) {
            tab = 'food';
          }
          cuisine = '';
          render();
        });
    },
    hide() {
      current = '';
      station = null;
      section.hidden = true;
    },
    addTab(t) {
      extras.push(t);
      if (station) render();
    },
  };
}

function dot(): HTMLSpanElement {
  const d = document.createElement('span');
  d.className = 'food-dot';
  d.setAttribute('aria-hidden', 'true');
  d.textContent = ' · ';
  return d;
}

function link(href: string, text: string, testid: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = text;
  a.dataset.testid = testid;
  return a;
}

/** Run `fn` once the page has loaded and the browser has a quiet moment. */
function whenIdle(fn: () => void): void {
  const idle = () =>
    'requestIdleCallback' in window ? window.requestIdleCallback(fn, { timeout: 3000 }) : setTimeout(fn, 500);
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
}
