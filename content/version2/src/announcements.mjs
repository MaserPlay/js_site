import { announcementIcon } from './project-mark.mjs';
function available(element) {
  return element && element.isConnected && !element.matches(':disabled') &&
    !element.closest('[inert],[hidden],[aria-hidden="true"],[aria-disabled="true"]') &&
    element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';
}
export function keepModalFocus(dialog) {
  dialog.addEventListener('keydown', event => {
    if (!dialog.open || event.defaultPrevented || event.isComposing ||
        event.ctrlKey || event.altKey || event.metaKey ||
        event.target.closest?.('dialog') !== dialog) return;
    // Escape uses the native cancel event, including the announcement history.
    if (event.key !== 'Tab') return;
    // Re-evaluate the links after an announcement refresh or media change.
    // Only links and buttons take part in the tab order in these dialogs.
    const controls = Array.from(dialog.querySelectorAll('a[href],button,[tabindex]')).filter(element =>
      element.tabIndex >= 0 && element.closest('dialog') === dialog && available(element));
    const current = dialog.ownerDocument.activeElement;
    const first = controls[0], last = controls[controls.length - 1];
    const reverse = event.shiftKey;
    if (controls.includes(current) && current !== (reverse ? first : last)) return;
    event.preventDefault();
    const next = reverse ? last : first;
    if (next) next.focus();
    else dialog.querySelector('h2[tabindex="-1"]')?.focus();
  });
}
// A single native dialog presents the complete collection without a detail/list detour.
export function mountAnnouncements({
  document,
  window,
  container,
  dialog,
  title,
  back,
  close,
  overview,
  access,
  count,
  ribbonTitle,
  ribbonImage,
  ribbonCount,
  ribbonExcerpt,
  records,
  labels,
  beforeOpen = () => {},
  feedback = () => {}
}) {
  keepModalFocus(dialog);
  let closing = false;
  let active = false,
    returnFocus = null;
  const state = () => window.history.state || {};
  const safeHref = value => {
    if (!value) return null;
    try {
      const url = new URL(value, document.location.origin);
      return ['https:', 'http:'].includes(url.protocol) ? value : null;
    } catch {
      return null;
    }
  };
  const render = () => {
    if (!dialog.open) dialog.showModal();
    title.focus({ preventScroll: true });
  };
  const show = event => {
    if (!records.length) return;
    if (active) {
      render();
      return;
    }
    const anchor = event?.currentTarget;
    returnFocus = anchor === access || anchor === overview ? anchor : document.activeElement;
    beforeOpen();
    active = true;
    window.history.pushState(
      {
        ...state(),
        announcement: { collection: true, entry: returnFocus === overview ? 'overview' : 'access' }
      },
      '',
      window.location.href
    );
    dialog.scrollTop = 0;
    render();
  };
  const dismiss = () => {
    if (!active || closing) return;
    closing = true;
    window.history.back();
  };
  const handlePopstate = () => {
    closing = false;
    const next = state().announcement,
      owned = active || !!next;
    // A Forward entry may refer to a collection the publisher has since removed.
    if (next && !active && !records.length) return false;
    if (next) {
      if (!active) {
        returnFocus =
          (next.entry || (window.location.hash ? 'access' : 'overview')) === 'overview' ? overview : access;
        beforeOpen();
      }
      active = true;
      render();
    } else if (active) {
      active = false;
      dialog.close();
      const trigger = [returnFocus, overview, access, document.getElementById('settings')].find(available);
      trigger?.focus({ preventScroll: true });
      returnFocus = null;
    }
    return owned;
  };
  title.textContent = labels.banners;
  back.hidden = true;
  let waiting = null;
  const fill = () => {
    container.replaceChildren();
    records.forEach((record, index) => {
    const article = document.createElement('article');
    article.className = 'banner banner-complete';
    const heading = document.createElement('h3');
    heading.id = 'banner-heading-' + index;
    heading.textContent = record.title;
    article.setAttribute('aria-labelledby', heading.id);
    article.append(announcementIcon(record, index));
    const body = document.createElement('div');
    body.className = 'banner-body';
    const text = document.createElement('p');
    text.textContent = record.description;
    body.append(heading, text);
    const href = safeHref(record.href);
    if (href) {
      const link = document.createElement('a');
      link.href = href;
      link.className = 'text-button banner-link';
      link.textContent = record.button || labels.open;
      feedback(link);
      body.append(link);
    }
    article.append(body);
    container.append(article);
  });
  access.hidden = overview.hidden = !records.length;
  count.textContent = ribbonCount.textContent = String(records.length);
  access.setAttribute('aria-label', labels.banners + ' · ' + records.length);
  access.setAttribute('aria-haspopup', 'dialog');
  access.setAttribute('aria-controls', dialog.id);
  if (records.length) {
    const first = records[0];
    ribbonTitle.textContent = first.title;
    ribbonExcerpt.textContent = first.description;
    const slot = document.getElementById(ribbonImage.id) || ribbonImage;
    slot.replaceWith(Object.assign(announcementIcon(first, 0), { id: ribbonImage.id }));
  }
  };
  fill();
  const update = next => {
    if (dialog.open || active) { waiting = next; return; }
    if (JSON.stringify(records) === JSON.stringify(next) &&
        !overview.querySelector('[data-garden-mark="fallback"]') &&
        !container.querySelector('[data-garden-mark="fallback"]')) return;
    records = next;
    fill();
  };
  dialog.addEventListener('close', () => {
    if (waiting) {
      const next = waiting;
      waiting = null;
      const previous = document.activeElement;
      update(next);
      if ((previous === overview || previous === access) && !available(previous)) {
        [overview, access, document.getElementById('settings')].find(available)?.focus({ preventScroll: true });
      }
    }
  });
  const cue = overview.querySelector('.announcement-read');
  if (cue?.firstChild) cue.firstChild.textContent = labels.allAnnouncements + ' ';
  overview.addEventListener('click', show);
  access.addEventListener('click', show);
  close.addEventListener('click', dismiss);
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    dismiss();
  });
  return { show, handlePopstate, update };
}
