// The native select and bindSolarCity own persistence and lighting. This view only
// commits on click / Enter. Keep the device clock available without a city.
import { cityTime, matchCities, normalizeCity } from './city-picker.mjs';

export function enhanceCityPicker(document, { select, cities, locale = 'ru', labels = {} }) {
  const label = document.getElementById('solar-city-label');
  const status = document.getElementById('solar-city-status');
  if (!label || !status || !select?.options.length || document.getElementById('solar-city-card')) return;
  const ru = locale.startsWith('ru'), lang = ru ? 'ru' : 'en';
  const local = select.options[0].textContent;
  const find = labels.citySearch || (ru ? 'Найти город' : 'Find a city');
  const name = city => city ? city.name[lang] : local;
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const aria = (node, key, value) => node.setAttribute('aria-' + key, String(value));
  const card = el('div', 'city-picker'), heading = el('div', 'city-heading');
  card.id = 'solar-city-card';
  card.setAttribute('role', 'group');
  aria(card, 'labelledby', label.id);
  const svg = tag => document.createElementNS('http://www.w3.org/2000/svg', tag);
  const sun = svg('svg'), rays = svg('path');
  sun.setAttribute('viewBox', '0 0 32 32');
  aria(sun, 'hidden', true);
  rays.setAttribute('d', 'M3 20h26M6 24h13m4 0h3M12 28h8M8 20a8 8 0 1 1 16 0M16 3v4M5 8l3 3m16 0 3-3M2 15l3 1m22 0 3-1');
  sun.append(rays);

  const trigger = el('button', 'city-trigger'), value = el('span', 'city-name'), clock = el('time', 'city-time');
  const panel = el('div', 'city-panel'), search = el('input', 'city-search'), list = el('div', 'city-list');
  const empty = el('p', 'city-empty', labels.cityNone || (ru ? 'Город не найден' : 'No city found'));
  trigger.id = 'solar-city-trigger';
  trigger.type = 'button';
  value.id = 'solar-city-value';
  panel.id = 'solar-city-panel';
  panel.hidden = empty.hidden = true;
  list.id = 'solar-city-list';
  list.setAttribute('role', 'listbox');
  list.tabIndex = -1;
  aria(list, 'labelledby', label.id);
  aria(trigger, 'labelledby', label.id + ' ' + value.id);
  aria(trigger, 'describedby', status.id);
  aria(trigger, 'controls', panel.id);
  aria(trigger, 'expanded', false);
  search.id = 'solar-city-search';
  search.type = 'search';
  search.placeholder = find;
  search.autocomplete = search.autocapitalize = 'off';
  search.spellcheck = false;
  search.enterKeyHint = 'done';
  search.setAttribute('role', 'combobox');
  aria(search, 'label', find);
  aria(search, 'autocomplete', 'list');
  aria(search, 'controls', list.id);
  aria(search, 'expanded', false);
  empty.setAttribute('role', 'status');
  empty.id = 'solar-city-empty';

  // One formatted string per zone per minute. No sorting or building rows at startup.
  let minute = -1, sorted, shown = [], active = -1;
  const times = new Map(), rows = new Map();
  function time(city) {
    if (!city) return '';
    const now = new Date(), stamp = Math.floor(now.getTime() / 60000);
    if (stamp !== minute) { minute = stamp; times.clear(); }
    if (!times.has(city.timeZone)) times.set(city.timeZone, cityTime(city, now, ru ? 'ru-RU' : 'en-GB'));
    return times.get(city.timeZone);
  }
  function option(city) {
    const id = city?.id || '';
    let row = rows.get(id);
    if (!row) {
      row = el('button', 'city-option');
      row.type = 'button';
      row.tabIndex = -1;
      row.id = 'solar-city-' + (id || 'local');
      row.dataset.value = id;
      row.setAttribute('role', 'option');
      row.append(el('span', 'city-name', name(city)));
      if (city) row.append(el('time', 'city-time'));
      rows.set(id, row);
    }
    if (city) row.lastElementChild.textContent = time(city);
    aria(row, 'selected', id === select.value);
    shown.push(row);
    return row;
  }
  function highlight(index) {
    shown[active]?.classList.remove('is-active');
    active = shown.length ? Math.max(0, Math.min(index, shown.length - 1)) : -1;
    const row = shown[active];
    if (!row) return search.removeAttribute('aria-activedescendant');
    row.classList.add('is-active');
    aria(search, 'activedescendant', row.id);
    // Only move this inner scroller. Never scroll the whole settings sheet on a keypress.
    const top = row.offsetTop, end = top + row.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (end > list.scrollTop + list.clientHeight) list.scrollTop = end - list.clientHeight;
  }
  function render() {
    if (!sorted) {
      const order = new Intl.Collator(lang);
      sorted = cities.slice().sort((a,b) => order.compare(name(a), name(b)));
    }
    shown[active]?.classList.remove('is-active');
    active = -1;
    shown = [];
    const query = normalizeCity(search.value), items = matchCities(sorted, query);
    const contents = document.createDocumentFragment();
    if (!query || (query.length >= 3 && normalizeCity(local).startsWith(query))) contents.append(option(null));
    if (query) {
      // Keep the best match first across both languages and regions.
      for (const city of items) contents.append(option(city));
    } else {
      for (const region of ['ru', 'world']) {
        const group = items.filter(city => (city.region || 'world') === region);
        if (!group.length) continue;
        const title = region === 'ru' ? labels.cityRussia || (ru ? 'Россия' : 'Russia') : labels.cityWorld || (ru ? 'Мир' : 'World');
        const head = el('div', 'city-group', title);
        head.setAttribute('role', 'presentation');
        contents.append(head);
        for (const city of group) contents.append(option(city));
      }
    }
    list.replaceChildren(contents);
    empty.hidden = shown.length > 0;
    if (empty.hidden) search.removeAttribute('aria-describedby');
    else aria(search, 'describedby', empty.id);
    list.scrollTop = 0;
    highlight(query ? 0 : shown.findIndex(row => row.dataset.value === select.value));
  }
  function sync() {
    const city = cities.find(c => c.id === select.value);
    value.textContent = name(city);
    clock.textContent = time(city);
    clock.hidden = !clock.textContent;
    card.dataset.active = String(!!city);
    trigger.disabled = select.disabled;
    if (!panel.hidden) render();
  }
  function open() {
    if (select.disabled || !panel.hidden) return;
    document.querySelectorAll('.control-picker').forEach(p => p.dispatchEvent(new Event('picker-close')));
    search.value = '';
    panel.hidden = false;
    aria(trigger, 'expanded', true);
    aria(search, 'expanded', true);
    sync();
    search.focus({ preventScroll: true });
    panel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function close(focus = false) {
    if (panel.hidden) return;
    panel.hidden = true;
    aria(trigger, 'expanded', false);
    aria(search, 'expanded', false);
    search.removeAttribute('aria-activedescendant');
    if (focus) trigger.focus();
  }
  function pick(row) {
    if (!row || panel.hidden || select.disabled) return;
    const next = row.dataset.value;
    close(true);
    if (select.value === next) return;
    select.value = next;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }
  trigger.addEventListener('click', () => panel.hidden ? open() : close());
  search.addEventListener('input', () => { if (!panel.hidden) render(); });
  list.addEventListener('click', e => pick(e.target.closest('.city-option')));
  card.addEventListener('keydown', e => {
    if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (panel.hidden) {
      if (e.target === trigger && ['ArrowUp', 'ArrowDown'].includes(e.key)) {
        e.preventDefault();
        open();
      }
      return;
    }
    if (e.key === 'Tab') {
      // Let the browser place focus first, including Shift+Tab back to the trigger.
      setTimeout(() => { if (document.activeElement !== search) close(); }, 0);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    }
    if (e.target !== search || e.shiftKey) return;
    const moves = { ArrowUp: active - 1, ArrowDown: active + 1, Home: 0, End: shown.length - 1 };
    if (e.key === 'Enter') { e.preventDefault(); pick(shown[active]); }
    else if (typeof moves[e.key] === 'number') { e.preventDefault(); highlight(moves[e.key]); }
  });
  // Closing on pointerdown would move the holiday controls before the tap reaches them.
  document.addEventListener('click', e => { if (!card.contains(e.target)) close(); }, true);
  card.addEventListener('picker-close', () => close());
  select.addEventListener('change', sync);
  select.addEventListener('picker-sync', sync);
  trigger.append(value, clock);
  panel.append(search, list, empty);
  sync();
  label.before(card);
  heading.append(sun, label);
  card.append(heading, select, trigger, panel, status);
  select.hidden = true;

  const panes = [card.closest('.settings-section'), card.closest('#preferences')].filter(Boolean);
  const visibility = new MutationObserver(() => {
    if (panes.some(p => p.hidden)) close();
    else sync();
  });
  for (const pane of panes) visibility.observe(pane, { attributes: true, attributeFilter: ['hidden'] });
  // Reuse the garden clock, without an extra timer or resetting keyboard focus.
  new MutationObserver(() => {
    if (panes.some(p => p.hidden) || minute === Math.floor(Date.now() / 60000)) return;
    clock.textContent = time(cities.find(c => c.id === select.value));
    if (!panel.hidden) for (const city of cities) {
      const row = rows.get(city.id);
      if (row?.isConnected) row.lastElementChild.textContent = time(city);
    }
  }).observe(status, { childList: true });
  return { open, close, sync, render, element: card };
}
