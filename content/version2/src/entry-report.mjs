// Local, opt-in startup diagnostics. No requests, persistence or identifiers.
// Resource Timing can withhold sizes on some browsers or cache responses.
export const GARDEN_BUILD = typeof __GARDEN_BUILD__ === 'string' ? __GARDEN_BUILD__ : 'garden873-private';
export function gardenLoadReport() {
  const p = window.performance;
  const mark = name => p.getEntriesByName?.('garden:' + name, 'mark')?.[0]?.startTime;
  const ms = value => Number.isFinite(value) ? Math.round(value) : null;
  let offset = 0;
  try {
    const frame = window.frameElement;
    if (frame?.id === 'version2' && frame.ownerDocument?.defaultView === parent) {
      const delta = p.timeOrigin - parent.performance.timeOrigin;
      const outer = parent.performance.getEntriesByType?.('navigation')?.[0];
      // Include a slow outer navigation. A later frame-only visit starts after the parent loaded.
      if (Number.isFinite(delta) && delta > 0 && p.getEntriesByType?.('navigation')?.[0]?.type !== 'reload' &&
          !(outer?.loadEventEnd > 0 && outer.loadEventEnd + 2 < delta)) offset = delta;
    }
  } catch {}
  const entries = p.getEntriesByType?.('resource') || [];
  const script = entries.find(e => e.name.includes('/garden.bundle.min.js'));
  const ready = mark('ready'), render = mark('first-frame');
  const local = entries.filter(e => e.name.startsWith(location.origin + '/'));
  const detail = local.filter(e => /\/(?:(?:(?:diffuse|leaves|flowers)(?:-uv1)?|trunk(?:-normal)?)\.(?:webp|png|jpe?g)|visitor-r7\.glb)$/.test(e.name.split(/[?#]/,1)[0]));
  const navigation = p.getEntriesByType?.('navigation')?.[0];
  return {
    build: GARDEN_BUILD, html: document.querySelector('meta[name="garden-build"]')?.content || null,
    frameOffset: ms(offset), navigation: navigation?.type || null,
    ready: ms(ready), frame: ms(render), fromEntry: ms(Math.max(ready, render) + offset),
    codeStart: ms(script?.startTime), codeEnd: ms(script?.responseEnd),
    transfer: script?.transferSize ?? null, encoded: script?.encodedBodySize ?? null,
    decoded: script?.decodedBodySize ?? null,
    world: ms(mark('world') - mark('renderer')), shader: ms(mark('shaders') - mark('world')),
    draw: ms(render - mark('shaders')),
    sceneryRequests: detail.length,
    sceneryLast: detail.length ? ms(Math.max(...detail.map(e => e.responseEnd))) : null,
    localResources: local.length, localTransfer: local.reduce((v, e) => v + (e.transferSize || 0), 0)
  };
}
export function entryDetails(document, host, ru) {
  const details = document.createElement('details');
  details.id = 'garden-startup';
  details.className = 'economy-hint';
  details.style.cssText = 'user-select:text;font-variant-numeric:tabular-nums;';
  const summary = document.createElement('summary');
  summary.style.cssText = 'cursor:pointer;padding:8px 0;';
  summary.textContent = ru ? 'Загрузка сада · V8.7.3' : 'Garden startup · V8.7.3';
  const body = document.createElement('div');
  body.style.cssText = 'white-space:pre-line;line-height:1.45;padding-bottom:8px;';
  details.append(summary, body);
  host.after(details);
  const show = () => {
    if (!details.open) return;
    const d = gardenLoadReport();
    const s = t => t == null ? '—' : (t / 1000).toFixed(2) + (ru ? ' с' : ' s');
    const kb = b => b > 0 ? (b / 1000).toFixed(0) + (ru ? ' кБ' : ' kB') : '—';
    const timed = (a,b,t) => (ru ? a : b) + ' · ' + s(t);
    const rows = [d.build, timed('До первого кадра', 'First frame', d.frame),
      timed('Сцена', 'Scene', d.world), timed('Подготовка шейдеров', 'Shader preparation', d.shader),
      timed('Отрисовка', 'Draw', d.draw)];
    if (d.frameOffset && d.fromEntry != null) rows.splice(1, 0, timed('От входа на сайт', 'From outer page', d.fromEntry));
    if (d.codeEnd != null) rows.push(timed('Скрипт', 'Script', d.codeEnd - d.codeStart));
    if (d.encoded > 0) rows.push((ru ? 'Скрипт до распаковки · ' : 'Encoded script · ') + kb(d.encoded));
    if (d.decoded > 0) rows.push((ru ? 'Скрипт после распаковки · ' : 'Decoded script · ') + kb(d.decoded));
    if (d.transfer >= 1000) rows.push((ru ? 'Передано со служебными данными · ' : 'Script transfer · ') + kb(d.transfer));
    else rows.push(ru ? 'Кэш или нет данных о передаче' : 'Cached or transfer unavailable');
    if (d.sceneryLast != null) rows.push(timed('Ресурсы сцены, последний ответ', 'Latest scenery response', d.sceneryLast));
    if (d.localTransfer >= 1000) rows.push((ru ? 'Ресурсы сада на момент открытия · ' : 'Garden resources so far · ') + kb(d.localTransfer));
    body.textContent = rows.join('\n');
  };
  details.addEventListener('toggle', show);
  return () => { details.removeEventListener('toggle', show); details.remove(); };
}
