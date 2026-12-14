// The Parking tab of the "near the station" panel: up to 5 carparks near the
// meeting station, nearest first, each with its weekday rate on show and the
// evening and weekend rates below. It reuses the panel's card row, so it
// looks like the food tabs.
import './parking.css';
import { parkingFor, type Carpark } from './lib/parking';

/** Fills `box` with the carparks near the station. */
export async function renderParking(station: { id: string; name: string }, box: HTMLElement): Promise<void> {
  box.setAttribute('aria-busy', 'true');
  let list: Carpark[];
  try {
    list = await parkingFor(station.id);
  } catch {
    box.removeAttribute('aria-busy');
    box.replaceChildren(note('Could not load parking. Reload the page to try again.', 'parking-error'));
    return;
  } finally {
    box.removeAttribute('aria-busy');
  }
  if (list.length === 0) {
    box.replaceChildren(note('No public carparks in our data near this station.', 'parking-empty'));
    return;
  }
  const ul = document.createElement('ul');
  ul.className = 'food-list parking-list';
  ul.dataset.testid = 'parking-list';
  ul.append(...list.map(card));
  box.replaceChildren(
    ul,
    note(
      'HDB rates from HDB. Mall and building rates from LTA’s list, last updated June 2024: check the sign at the gantry.',
      'parking-source',
    ),
  );
}

function card(c: Carpark): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'food-item parking-item';
  li.dataset.testid = 'parking-item';

  const name = document.createElement('b');
  name.textContent = c.name.replace(/ \(HDB\)$/, '');
  name.title = c.name;

  const meta = document.createElement('span');
  meta.className = 'food-meta';
  meta.textContent = `${c.kind === 'hdb' ? 'HDB' : 'Mall / building'} · about ${c.walkMinutes} min walk`;

  const price = document.createElement('span');
  price.className = 'parking-price';
  price.dataset.testid = 'parking-price';
  price.textContent = c.headline;
  price.title = c.headline;

  const more = document.createElement('span');
  more.className = 'parking-more';
  // The weekday line repeats the headline, so it shows only what follows it.
  const rest = c.details.map((d) => (d.startsWith('Weekdays: ') ? d.slice(10).replace(c.headline, '').replace(/^;\s*/, '') : d));
  const text = rest.filter(Boolean).join(' · ');
  more.textContent = text;
  more.title = c.details.join('\n');

  const link = document.createElement('a');
  link.className = 'parking-go';
  link.href = `https://www.google.com/maps/dir/?api=1&destination=${c.lat},${c.lng}`;
  link.target = '_blank';
  link.rel = 'noopener';
  link.textContent = 'Directions';

  li.append(name, meta, price);
  if (text) li.append(more);
  li.append(link);
  return li;
}

function note(text: string, testid: string): HTMLParagraphElement {
  const p = document.createElement('p');
  p.className = testid === 'parking-source' ? 'parking-note' : 'food-msg';
  p.dataset.testid = testid;
  p.textContent = text;
  return p;
}
