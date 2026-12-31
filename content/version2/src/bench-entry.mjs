// One local snapshot per document and an optional, user-requested pair.
// Keep browser navigation timing separate from the frame's own marks.
// No request URLs, project titles, visitor IDs, cookies or referrers are exported.
import { GARDEN_BUILD } from './entry-report.mjs';

const KEY = 'garden-load-comparison-v1';
const stateName = 'gardenReloadTestId';
const ageLimit = 180000;
const n = v => Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : null;
const diff = (a, b) => Number.isFinite(a) && Number.isFinite(b) && b >= a ? n(b - a) : null;
const size = v => Number.isFinite(v) && v >= 0 ? v : null;
let observed = null, returning = null, notice = false;
function owner() {
  try {
    const f = window.frameElement;
    if (window.parent !== window && window.parent === window.top && f?.id === 'version2' &&
        f.ownerDocument.defaultView === window.parent && parent.location.origin === location.origin &&
        /^\/content\/version2\/?$/.test(parent.location.pathname)) return window.parent;
  } catch {}
  return window;
}
export function mirrorChoice871(key,value) {
  try {
    const host=owner();
    if(host===window || !/^https?:$/.test(location.protocol) ||
       !/^\/content\/version2\/v2\.(ru|en)\.html$/.test(location.pathname) ||
       window.frameElement?.tagName!=='IFRAME' || window.frameElement.contentWindow!==window)return;
    const valid=key==='season' ? [null,'winter','spring','summer','autumn'] :
      key==='time' ? [null,'morning','day','sunset','night'] :
      key==='mobileUltra' ? ['on','off'] : key==='lowFps' ? ['off','high'] :
      key==='perf' ? ['1','0'] : [];
    if(!valid.includes(value))return;
    const url=new URL(host.location.href);
    if(url.origin!==location.origin)return;
    if(value===null)url.searchParams.delete(key);
    else url.searchParams.set(key,value);
    if(url.href!==host.location.href)host.history.replaceState(host.history.state,'',url);
  } catch { /* A disallowed outer history write must not undo an in-frame choice. */ }
}
export function entryComparison871(first,again) {
  const finite=v=>Number.isFinite(v)&&v>=0;
  const anchored=o=>o?.wrapper===true && o.inner?.type==='navigate' &&
    (o.outer?.type==='navigate'||o.outer?.type==='reload') && finite(o.offsetMs) &&
    finite(o.readyMs) && finite(o.fromEntryMs) && Math.abs(o.fromEntryMs-o.readyMs-o.offsetMs)<.21;
  const outer=anchored(first)&&(!again||anchored(again));
  const partial=!outer&&!!(first?.wrapper||again?.wrapper);
  const compatible=finite(first?.readyMs)&&finite(again?.readyMs)&&
    (outer||(first.wrapper===false&&again.wrapper===false));
  const point=o=>{
    if(!o)return null;
    const offset=outer?o.offsetMs:0;
    const at=v=>finite(v)?Math.round((v+offset)*10)/10:null;
    const t={readyMs:outer?o.fromEntryMs:at(o.readyMs),firstFrameMs:at(o.firstFrameMs),
      controlsMs:at(o.controlsMs),visibleMs:at(o.visibleMs)};
    for(const k of ['firstProjectMs','eighthProjectMs','allProjectsMs','firstScreenDrawMs',
      'eighthScreenDrawMs','lastLocalDrawMs','allLocalDrawnMs','sampledMs'])t[k]=at(o.projects?.[k]);
    for(const k of ['lastPanelDrawMs','lastObservedDrawMs'])t[k]=at(o.projects?.details?.[k]);
    return t;
  };
  return {basis:outer?'wrapper':'3d',partial,compatible,first:point(first),again:point(again)};
}
export function clockLabel871(comparison,ru) {
  if(comparison.partial&&!comparison.again)return ru?
    'Время от запуска 3D. Полное время входа через оболочку недоступно.':
    'Timed from 3D navigation. Full site entry time is unavailable.';
  if(comparison.partial)return ru?
    'Время от запуска 3D. Входы через оболочку несопоставимы.':
    'Timed from 3D navigation. Full site entries cannot be compared.';
  return comparison.basis==='wrapper'?
    (ru?'Время от открытия сайта.':'Timed from site navigation.'):
    (ru?'Время от запуска 3D.':'Timed from 3D navigation.');
}
function routeKind() {
  return (owner() === window ? 'page:' : 'wrapper:') + location.pathname;
}
function nav(win) {
  const p = win.performance;
  const item = p.getEntriesByType?.('navigation')?.[0];
  return {
    type: item?.type || (p.navigation?.type === 1 ? 'reload' : null),
    requestMs: n(item?.requestStart), firstByteMs: n(item?.responseStart),
    serverWaitMs: diff(item?.requestStart, item?.responseStart),
    dnsMs: diff(item?.domainLookupStart, item?.domainLookupEnd),
    connectionMs: diff(item?.connectStart, item?.connectEnd),
    tlsMs: item?.secureConnectionStart > 0 ? diff(item.secureConnectionStart, item.connectEnd) : null,
    bodyMs: diff(item?.responseStart, item?.responseEnd), endMs: n(item?.responseEnd),
    interactiveMs: item?.domInteractive > 0 ? n(item.domInteractive) : null,
    domReadyMs: item?.domContentLoadedEventEnd > 0 ? n(item.domContentLoadedEventEnd) : null,
    loadMs: item?.loadEventEnd > 0 ? n(item.loadEventEnd) : null,
    transferBytes: size(item?.transferSize), encodedBytes: size(item?.encodedBodySize),
    decodedBytes: size(item?.decodedBodySize)
  };
}
function resources(p, until) {
  const rows = p.getEntriesByType?.('resource') || [];
  let local = 0, transfer = 0, encoded = 0, remote = 0, unavailable = 0, script = null;
  const phase = {};
  for (const entry of rows) {
    if (!(entry.responseEnd > 0 && entry.responseEnd <= until)) continue;
    if (!entry.name.startsWith(location.origin + '/')) { remote++; continue; }
    const path = entry.name.slice(location.origin.length).split(/[?#]/)[0];
    const group = /\/garden\.bundle(?:\.min)?\.js$/.test(path) ? 'engine' :
      /\.css$/.test(path) ? 'styles' : /\.glb$/.test(path) ? 'model' :
      /\.m?js$/.test(path) ? 'otherScripts' : /\.(?:png|webp|jpe?g)$/.test(path) ? 'textures' :
      /\.bin$/.test(path) ? 'geometry' : 'other';
    const slot = phase[group] ||= {count:0,lastMs:0,transferBytes:0};
    slot.count++;
    slot.lastMs = n(Math.max(slot.lastMs, entry.responseEnd));
    slot.transferBytes += size(entry.transferSize) || 0;
    local++;
    if (size(entry.transferSize) == null) unavailable++;
    transfer += size(entry.transferSize) || 0;
    encoded += size(entry.encodedBodySize) || 0;
    if (group === 'engine' && !script) script = {
      startMs: n(entry.startTime), endMs:n(entry.responseEnd),
      elapsedMs: diff(entry.startTime, entry.responseEnd), firstByteMs:n(entry.responseStart),
      transferBytes:size(entry.transferSize), encodedBytes:size(entry.encodedBodySize),
      decodedBytes:size(entry.decodedBodySize)
    };
  }
  return { local, remote, transferBytes: local && local !== unavailable ? transfer : null,
    encodedBytes:local && local !== unavailable ? encoded : null, unavailable, script, phase };
}
// Run once after both control setup and the first completed draw. Treat the
// 'ready' mark as a fixed cutoff even if the test button is pressed much later.
export function rememberOpening(settings) {
  if (observed) return;
  try {
    const top = owner(), p = window.performance, t = top.performance;
    const stamp = name => p.getEntriesByName?.('garden:' + name,'mark')?.[0]?.startTime;
    const boot=stamp('boot'), identity=stamp('identity'), renderer=stamp('renderer'),
      world=stamp('world'), bound=stamp('controls'), ready=stamp('ready'),
      first=stamp('first-frame'), shaders=stamp('shaders');
    const end=Math.max(bound,ready,first);
    if (!Number.isFinite(end)) return;
    const clock = Number.isFinite(p.timeOrigin) && Number.isFinite(t.timeOrigin);
    const wrapper = top !== window;
    const offset=wrapper && clock ? p.timeOrigin - t.timeOrigin : 0;
    const outer = nav(top), inner = wrapper ? nav(window) : outer;
    // A frame-only retry or locale change isn't an outer-page navigation.
    const sameEntry=!wrapper || (clock && offset>=0 && inner.type!=='reload' &&
      !(outer.loadMs > 0 && outer.loadMs + 2 < offset));
    const delivery=resources(p,end), engine=delivery.script;
    let atReady=null;
    try {
      const p=projectTimings();
      atReady={sampledMs:p.sampledMs,firstProjectMs:p.firstProjectMs,eighthProjectMs:p.eighthProjectMs,
        allProjectsMs:p.allProjectsMs,selectable:p.selectable,total:p.total,lastLocalDrawMs:p.lastLocalDrawMs,
        allLocalDrawnMs:p.allLocalDrawnMs,pending:p.pending,unseen:p.unseen,failed:p.failed,
        screensDrawn:p.screensDrawn,firstScreenDrawMs:p.firstScreenDrawMs,eighthScreenDrawMs:p.eighthScreenDrawMs,details:p.details};
    } catch {}
    observed = {
      atReady,build:GARDEN_BUILD, html:document.querySelector('meta[name="garden-build"]')?.content || null,
      wrapper, outer, inner, offsetMs:sameEntry?n(offset):null,
      readyMs:n(end), fromEntryMs:sameEntry?n(end+offset):null, firstFrameMs:n(first),
      controlsMs:n(bound), visibleMs:n(ready), bootMs:n(boot),
      visible:!document.hidden, settings,
      stages:{engineMs:engine?.elapsedMs??null, afterEngineMs:diff(engine?.endMs,boot),
        dataMs:diff(boot,identity), rendererMs:diff(identity,renderer),
        worldMs:diff(renderer,world), preparationMs:diff(world,shaders),
        drawMs:diff(shaders,first), revealMs:diff(first,ready)},
      delivery, outerDelivery:wrapper && sameEntry ? resources(t,end+offset) : null
    };
  } catch { observed=null; }
}
export const opening = () => observed;
const identifier = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,12);
const serial = (v) => typeof v === 'string' && /^[a-z0-9]{5,18}-[a-z0-9]{4,12}$/.test(v);
function forget(store) {
  try { store.removeItem(KEY); } catch {}
}
function write(value) {
  const store = window.sessionStorage, raw=JSON.stringify(value);
  if (raw.length > 64000) throw Error('Result too large');
  store.setItem(KEY,raw);
  if (store.getItem(KEY) !== raw) throw Error('No session storage');
}
export function armPair(scene) {
  if (!observed || observed.readyMs==null) return null;
  try {
    const id=identifier();
    if (!serial(id)) return null;
    const request={id,scene,scheme:1,stage:'running',scope:routeKind(),first:observedEntry(),
      created:Date.now(),startClock:owner().performance.timeOrigin};
    write(request);
    return request;
  } catch { return null; }
}
export function cancelPair(ticket) {
  if (!ticket) return;
  try {
    const data=JSON.parse(window.sessionStorage.getItem(KEY));
    if (data?.id===ticket.id) forget(window.sessionStorage);
  } catch {}
}
export function reloadAfter(ticket,flight) {
  const host=owner();
  let before, tagged=false;
  try {
    before=host.history.state;
    if (before!=null && (Array.isArray(before)||typeof before!=='object')) throw Error('Unknown history shape');
    if (ticket.scope!==routeKind() || JSON.parse(window.sessionStorage.getItem(KEY))?.id!==ticket.id)
      throw Error('Session changed');
    write({...ticket,stage:'reload',first:observedEntry()||ticket.first,saved:Date.now(),flight});
    host.history.replaceState({...before,[stateName]:ticket.id},'');
    tagged=true;
    host.location.reload();
    return true;
  } catch {
    if (tagged) try { host.history.replaceState(before,''); } catch {}
    cancelPair(ticket);
    return false;
  }
}
// Consume the one-shot token *before* presenting anything. Keep all native
// project and history fields. Never automatically start another route here.
export function claimPair() {
  try {
    const host=owner(), state=host.history.state, id=state?.[stateName];
    if (!id) return false;
    notice=true;
    const clean={...state};
    delete clean[stateName];
    host.history.replaceState(Object.keys(clean).length?clean:null,'');
    const raw=window.sessionStorage.getItem(KEY);
    if (!serial(id) || !raw || raw.length>64000) { forget(window.sessionStorage);return true; }
    const r=JSON.parse(raw);
    forget(window.sessionStorage);
    const age=Date.now()-r.saved;
    const flight=r.flight, fps=flight?.stats, first=r.first;
    if (r.scheme!==1 || r.id!==id || r.stage!=='reload' || r.scope!==routeKind() ||
        !Number.isFinite(age) || age<0 || age>ageLimit || nav(host).type!=='reload' ||
        (Number.isFinite(r.startClock) && r.startClock===host.performance.timeOrigin) ||
        first?.build!==GARDEN_BUILD || first.html!==document.querySelector('meta[name="garden-build"]')?.content ||
        !first.outer || !first.inner || !first.delivery || !first.stages || !first.settings ||
        !Number.isFinite(first.readyMs) || flight?.specs?.build!==GARDEN_BUILD ||
        !['winter','summer'].includes(r.scene) || r.scene!==flight.scene ||
        !fps?.frameMs || !fps.cpuMs || !fps.calls || !fps.triangles || !fps.pauses ||
        !Number.isFinite(fps.avgFps) || !Number.isFinite(fps.frames) || !Number.isFinite(flight.at) ||
        !Array.isArray(flight.graph) || flight.graph.length>242 || !flight.graph.every(Number.isFinite)) return true;
    returning={id,flight,first};
    notice=false;
    return true;
  } catch {
    try { forget(window.sessionStorage); } catch {}
    return !!notice;
  }
}
export function takePair() {
  const r=returning;
  returning=null;
  if (!r || !observed) return null;
  const same = (a,b) => ['graphics','autoQuality','ratio','width','height','season','time','lighting','projects']
    .every(k=>a[k]===b[k]);
  const again=observedEntry(),comparison=entryComparison871(r.first,again);
  return {...r.flight,opening:r.first,pair:{id:r.id,again,comparison,matched:comparison.compatible&&same(r.first.settings,observed.settings)}};
}

// The card is mounted only on request. All values in a restored payload
// are escaped, and all numbers are checked before formatting.
export function copyKeys(ru) {
  const pick=(left,right)=>ru?left:right;
  return {
    title:pick('Вход в сад','Garden startup'),single:pick('Открытие страницы','Page opening'),
    second:pick('После обновления','After reload'),first:pick('Первое открытие','First opening'),
    now:pick('Первое наблюдаемое открытие. Начальное состояние кеша неизвестно.','First observed opening. The initial cache state is unknown.'),
    hint:pick('До готовности управления. Обычное обновление может использовать кеш.','Time to control readiness. A normal reload can reuse cached data.'),
    action:pick('Тест и перезагрузка','Test and reload'),export:pick('Скачать JSON','Save JSON'),
    share:pick('Поделиться','Share'),
    warn:pick('Маршрут на 38 с, затем одно обновление страницы. Сравнение откроется само.','38-second flight, then one page reload. The comparison will open automatically.'),
    fail:pick('Пара не сохранена. Обновления не будет. Можно запустить обычный тест и скачать JSON.','Could not save a pair. No reload will occur. Run a regular test and save JSON instead.'),
    lost:pick('Не удалось сопоставить входы. Доступен новый тест.','The two openings could not be matched. Start a new test.'),
    mismatch:pick('Настройки или размер экрана изменились. Сравнивайте с осторожностью.','Settings or screen size changed. Compare with care.'),
    unavailable:pick('Время входа недоступно в этом браузере.','This browser did not report startup times.'),
    stopped:pick('Перестройка сада ещё не закончена. Дождитесь остановки островов.','The garden is rearranging. Wait for the islands to settle.'),
    failedSave:pick('Браузер не смог сохранить файл. Можно скопировать текст.','Could not save the file. You can copy the text instead.'),
    copyFail:pick('Копирование недоступно. Выберите «Скачать JSON».','Copy unavailable. Choose Save JSON.')
  };
}
export function entryBlock(r, ru, esc) {
  const words=copyKeys(ru), tr=(a,b)=>ru?a:b;
  const pair=r?.pair, first=r?.opening||observedEntry(), last=pair?.again;
  const number=(x,d=0)=>Number.isFinite(x)?(ru?x.toFixed(d).replace('.',','):x.toFixed(d)):'—';
  const seconds=x=>Number.isFinite(x)?number(x/1000,2)+tr(' с',' s'):'—';
  const clock=entryComparison871(first,last), point=x=>x===first?clock.first:clock.again;
  const time=x=>seconds(point(x).readyMs);
  const info=(x,label)=>'<div><small>'+label+'</small><strong>'+time(x)+'</strong></div>';
  const ms=x=>Number.isFinite(x)?number(x,1)+tr(' мс',' ms'):'—';
  const kb=x=>Number.isFinite(x)?number(x/1000,1)+tr(' кБ',' kB'):'—';
  const row=(label,fn,fmt=ms)=>'<tr><th scope="row">'+label+'</th><td>'+esc(fmt(fn(first)))+'</td>'+
   (last?'<td>'+esc(fmt(fn(last)))+'</td>':'')+'</tr>';
  if(!first)return '<p class="bench-note">'+words.unavailable+'</p>';
  const source=x=>x.settings.graphics+' ×'+number(x.settings.ratio,2);
  const navigation=x=>clock.basis==='wrapper'?x.outer:x.inner;
  const origin=x=>navigation(x).type||'—';
  return '<section class="bench-opening" aria-label="'+words.title+'"><div class="bench-loads">'+
    info(first,words.first)+(last?info(last,words.second):'')+'</div>'+
    '<p class="bench-note">'+words.now+' '+words.hint+'</p>'+
    '<p class="'+(clock.partial?'bench-alert':'bench-note')+'">'+clockLabel871(clock,ru)+'</p>'+
    (pair&&!pair.matched&&!clock.partial?'<p class="bench-alert">'+words.mismatch+'</p>':'')+
    '<details id="bench-entry-details"'+(pair?' open':'')+'><summary>'+tr('Этапы загрузки','Startup stages')+'</summary>'+
    '<table><thead><tr><th>'+tr('Этап','Stage')+'</th><th>'+tr('Вход','First')+'</th>'+
    (last?'<th>'+tr('Повтор','Reload')+'</th>':'')+'</tr></thead><tbody>'+
    row(tr('Навигация','Navigation'),origin,String)+row(tr('Качество','Graphics'),source,String)+
    row(tr('Первый байт','First byte'),x=>navigation(x).firstByteMs)+
    (clock.basis==='wrapper'?row(tr('До старта 3D','Frame offset'),x=>x.offsetMs):'')+
    row(tr('Загрузка JS','JS transfer'),x=>x.stages.engineMs)+
    row(tr('Передано JS','JS transferred'),x=>x.delivery.script?.transferBytes,kb)+
    row(tr('Подготовка данных','Data setup'),x=>x.stages.dataMs)+
    row(tr('Рендерер','Renderer'),x=>x.stages.rendererMs)+
    row(tr('Мир','World'),x=>x.stages.worldMs)+
    row(tr('Интерфейс и шейдеры','UI and shaders'),x=>x.stages.preparationMs)+
    row(tr('Отрисовка','Drawing'),x=>x.stages.drawMs)+
    row(tr('Первый кадр 3D','First 3D frame'),x=>point(x).firstFrameMs)+
    row(tr('Управление 3D','3D controls'),x=>point(x).readyMs)+
    row(tr('Первый проект','First project'),x=>point(x).firstProjectMs)+
    row(tr('Доступно восемь','Eight selectable'),x=>point(x).eighthProjectMs)+
    row(tr('Все в списке','Whole list'),x=>point(x).allProjectsMs)+
    row(tr('Наблюдаемые детали','Tracked details'),x=>point(x).allLocalDrawnMs)+
    row(tr('Ресурсы 3D','3D transfers'),x=>x.delivery.transferBytes,kb)+
    '</tbody></table><p class="bench-note">'+tr(
     'Ресурсы 3D — завершённые к этому моменту запросы с того же сайта, включая JS. Ноль может означать кеш или ограничение браузера. Интервалы могут пересекаться.',
     '3D transfers include completed same-site requests up to readiness, including JS. Zero can mean cache or limited reporting. Intervals may overlap.')+
    '</p></details></section>';
}
export function entrySummary(r,ru) {
  if (!r?.opening) return '';
  const clock=entryComparison871(r.opening,r.pair?.again);
  const one=(x,k)=>k+' · '+((clock.basis==='wrapper'?x.outer:x.inner).type||'—')+' · '+((x===r.opening?clock.first:clock.again).readyMs??'—')+' ms · '+
    (ru?'мир ':'world ')+(x.stages.worldMs??'—')+' ms · '+(ru?'UI и шейдеры ':'UI and shaders ')+(x.stages.preparationMs??'—')+' ms';
  const s=copyKeys(ru);
  return [s.now,clockLabel871(clock,ru),one(r.opening,s.first),r.pair&&one(r.pair.again,s.second),
    r.pair&&!r.pair.matched&&!clock.partial?s.mismatch:null,r.pair&&('ID '+r.pair.id)].filter(Boolean).join('\n');
}
export function offerReport(last,share,fail) {
  try {
    const bundle={schema:'garden-test/1',notes:{
      timing:'Navigation to first completed draw and bound controls. Not a first-input measure. First observed cache state unknown.',
      repeat:'pair.comparison uses one clock for both entries. Raw marks in opening and again keep their original origins. A normal reload may reuse cache. Route FPS is measured before the reload.',
      transfers:'Same-origin completed resource timings up to readiness, in bytes. Zero may reflect a cache hit or unavailable data. Durations can overlap.',
      cpu:'Main-thread frame duration including draw submission and possible waits. Not CPU utilisation.',
      revision:'The original list is sealed on replacement. firstDrawContent records the initial panel submission. canvasContent only describes CPU paint. Neither proves presentation.',
      projects:'Choice and local detail times start at the 3D document navigation. Add offsetMs for the wrapper. Assets end at first main-camera draw submission. A missing mark may indicate an unseen detail.',
      memory:'Sampled JS heap, not total application or graphics memory.',
      environment:'The browser cannot measure phone temperature here. Missing counters are null.'},
      result:{...last,
        comparable:!(last.opening?.interrupted||last.pair?.again?.interrupted||last.pair?.matched===false||
          last.resized||last.stats?.countMatches!==true||last.stats?.pauses?.maxMs>=2000)}};
    const name='Garden-'+last.specs.build.replace(/[^A-Za-z0-9_.-]/g,'')+'-'+(last.pair?.id||last.at)+'.json';
    sendGardenReport(bundle,name,share,fail);
  }catch{fail()}
}
function sendGardenReport(bundle,name,share,fail,cancel871){
  try{
    const text=JSON.stringify(bundle,null,2);
    if (share&&navigator.share&&typeof File==='function'){
      const file=new File([text],name,{type:'application/json'});
      if(navigator.canShare?.({files:[file]})){
        navigator.share({files:[file],title:'Garden'}).catch(e=>{if(e?.name!=='AbortError')fail();else cancel871?.()});return;
      }
    }
    const link=document.createElement('a');
    if(cancel871&&(share||!('download' in link))){fail();return}
    const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
    link.href=url;link.download=name;link.target='_blank';link.rel='noopener';link.hidden=true;
    document.body.append(link);
    try{link.click()}finally{
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    }
  }catch{fail()}
}
export function shareAvailable() {
  try{return !!(navigator.share&&navigator.canShare?.({files:[new File(['{}'],'garden.json',{type:'application/json'})]}))}
  catch{return false}
}

// One deliberately triggered QA series in this tab. On the ordinary path
// only lifecycle events mark interruptions. No timer or reporting loop.

// Use explicit lifecycle information to qualify a sample. A gap on
// the main thread alone is not evidence of a locked screen.
let interruptedOpening = null;
function interruptions() {
  if (interruptedOpening) return interruptedOpening;
  if (document.hidden) return 'hidden';
  try {
    const ticks=performance.getEntriesByType('visibility-state');
    if(ticks.some(t=>t.name==='hidden'))return 'hidden';
  } catch {}
  return null;
}
if (typeof document!=='undefined') {
  if (document.hidden) interruptedOpening='hidden';
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)interruptedOpening||='hidden';
  });
  document.addEventListener('freeze',()=>{ interruptedOpening||='freeze' });
  window.addEventListener('pageshow',e=>{if(e.persisted)interruptedOpening||='page-cache'});
}
export function observedEntry() {
  if (!observed)return null;
  const interrupted=interruptions();
  const data={...observed,interrupted};
  try { data.projects=projectTimings(); } catch { data.projects=null; }
  return data;
}

const seriesKey = 'garden-series-flight-v1';
const seriesStep = 'gardenSeriesStep';
export const qualityOrder = ['low','medium','high','ultra'];
export const deviceLabels = ['realme','iphone','poco','other'];
export function seriesRequested() {
  try { return [location, owner().location].some(loc =>
    new URLSearchParams(loc.search).get('bench') === 'suite'); }
  catch { return false; }
}
const sameBuild = it => it && it.build === GARDEN_BUILD && Number.isFinite(it.readyMs)
  && !!it.settings && it.html === document.querySelector('meta[name="garden-build"]')?.content;
function safeSeries(s) {
  if (s?.sustained!==undefined && (!['high','ultra'].includes(s.sustained)||s.rounds!==1)) return false;
  const expected=s?.sustained?1:4*s?.rounds;
  if (s?.schema !== 'garden-series/1' || !deviceLabels.includes(s.label) ||
      ![1,2,3].includes(s.rounds) || s.scene !== 'winter' ||
      !['progress','complete','stopped'].includes(s.status) ||
      !Array.isArray(s.runs) || s.runs.length > expected || !sameBuild(s.opening)) return false;
  if ((s.status === 'complete') !== (s.runs.length === expected)) return false;
  return s.runs.every((r,i) => r.quality === (s.sustained||qualityOrder[i%4]) && r.round === (i>>2)+1 &&
    r.scene === s.scene && sameBuild(r.opening) && r.specs?.build === GARDEN_BUILD &&
    r.specs.settings?.graphics === r.quality && r.opening.settings.graphics === r.quality &&
    r.stats?.countMatches === true && r.stats.frames > 0 && Number.isFinite(r.stats.avgFps) &&
    Number.isFinite(r.stats.frameMs?.p95) && Number.isFinite(r.stats.frameMs?.p99));
}
export function nextSeriesPage(data) {
  const top = owner();
  let before, tagged=false;
  try {
    before=top.history.state;
    if (before!=null && (Array.isArray(before) || typeof before!=='object')) return false;
    if (before?.[seriesStep] || before?.[stateName] || !safeSeries(data)) return false;
    const step=identifier();
    if (!serial(step)) return false;
    const packed=JSON.stringify({step,saved:Date.now(),origin:top.performance.timeOrigin,scope:routeKind(),data});
    if (packed.length>256000) return false;
    const store=window.sessionStorage;
    store.setItem(seriesKey,packed);
    if(store.getItem(seriesKey)!==packed) throw Error();
    top.history.replaceState({...before,[seriesStep]:step},'');
    tagged=true;
    top.location.reload();
    return true;
  } catch {
    if (tagged) try { top.history.replaceState(before,''); } catch {}
    try { window.sessionStorage.removeItem(seriesKey); } catch {}
    return false;
  }
}
// Claim BEFORE creating WebGL. A canvas cannot switch its MSAA attributes.
// Never use a URL parameter to resume a flight. Remove the ticket on read,
// so a manual refresh, stale history or recovery after a crash cannot replay it.
export function claimSeries() {
  let armed=false;
  try {
    const top=owner(), state=top.history.state, step=state?.[seriesStep];
    if(!step) return null;
    armed=true;
    const clean={...state};
    delete clean[seriesStep];
    top.history.replaceState(Object.keys(clean).length ? clean : null,'');
    const raw=window.sessionStorage.getItem(seriesKey);
    window.sessionStorage.removeItem(seriesKey);
    if (!serial(step) || !raw || raw.length>256000 || state[stateName]) throw Error();
    const {step:tag,saved,origin,scope,data}=JSON.parse(raw);
    const age=Date.now()-saved;
    if(tag!==step || scope!==routeKind() || !Number.isFinite(age) || age < 0 || age>ageLimit ||
      nav(top).type!=='reload' || (Number.isFinite(origin)&&origin===top.performance.timeOrigin) ||
      !safeSeries(data)) throw Error();
    return {data,quality:data.status==='progress' ? (data.sustained||qualityOrder[data.runs.length%4]) : null};
  } catch { return armed ? {lost:true} : null; }
}
export function offerSeries(data,share,fail,cancel871) {
  const filename='Garden-'+GARDEN_BUILD.replace(/[^A-Za-z0-9_.-]/g,'')+'-'+data.label+'-'+(data.sustained?'endurance-'+data.sustained:data.rounds+'x')+'.json';
  sendGardenReport(data,filename,share,fail,cancel871);
}

export function runBreaks(frames) {
  let above25=0, above50=0, peak=0;
  for(const t of frames){if(t>25)above25++;if(t>50)above50++;peak=Math.max(peak,t)}
  const edge=reverse=>{
    let ms=0,n=0;
    while(n<frames.length&&ms<5000){ms+=frames[reverse?frames.length-1-n:n];n++}
    return ms>=5000?1000*n/ms:null
  };
  return {above25,above50,maxMs:peak,firstFiveFps:edge(false),lastFiveFps:edge(true)};
}

// Local scene milestones. The var and function declarations are deliberately hoisted.
var traceBook871;
export function entryTrace871(){return traceBook871??=createTiming871()}
export function projectTimings(){return entryTrace871().snapshot()}
function createTiming871(){
  const time=()=>globalThis.performance?.now?.()??null;
  const round=v=>Number.isFinite(v)&&v>=0?Math.round(v*10)/10:null;
  const scenes=new WeakMap(), textures=new WeakMap(), byList=new WeakMap();
  let active=null,first=null,attempts=0,feed=null,trial=null,frame=null;
  const choices={firstProjectMs:null,eighthProjectMs:null,allProjectsMs:null,selectable:0,total:0};
  const row=(kind,defer=false)=>({kind,defer,requestedMs:null,loadedMs:null,decodeStartMs:null,decodeEndMs:null,
    objectStartMs:null,objectMs:null,firstDrawMs:null,previewMs:null,previewDrawMs:null,failed:false,uses:[]});

  // Weak keys and plain values only. Repainting the same texture never creates
  // a second draw listener. An updated canvas is not evidence of presentation.
  const pictures871=new WeakMap();
  let sealed871=null,choiceSeen871=false;
  const counts871=()=>({image:0,icon:0,placeholder:0,otherMap:0,unknown:0});
  function picture871(texture){
    if(!texture)return null;
    let a=pictures871.get(texture);
    if(!a){a={kind:'unknown',version:null};pictures871.set(texture,a)}
    return a;
  }
  function paint871(texture,kind){
    if(sealed871||!texture)return;
    const a=picture871(texture);
    a.kind=kind==='image'||kind==='icon'||kind==='placeholder'?kind:'unknown';
    a.version=texture.version;
  }
  function observePanel871(book,part,r,mat,at){
    const t=part.panel871,p=part.paint871;
    let kind='unknown';
    if(t&&mat.map!==t)kind='otherMap';
    else if(t?.image&&Number.isFinite(t.version)&&p?.version===t.version&&
            r.properties?.get?.(t)?.__version===t.version)kind=p.kind;
    book.content871[kind]++;
    book.lastPanel871=at;
  }
  function painted871(book){
    const by=counts871();
    for(const p of book?.panels871||[])by[p?.kind||'unknown']++;
    return by;
  }
  function detail871(book,last,required,pending,failed,unseen){
    const panel=book?.lastPanel871??null;
    const latest=last==null?panel:panel==null?last:Math.max(last,panel);
    const screens=book?.panels871?.length??book?.panelCount871??0;
    return {requiredLocal:required,drawnLocal:required-pending.length-failed.length-unseen.length,
      panelCount:screens,lastPanelDrawMs:round(panel),lastObservedDrawMs:round(latest),
      firstDrawContent:{...(book?.content871||counts871())},
      canvasContent:{...(book?.canvas871||painted871(book))}};
  }
  // Run once, before applying matching-slot metadata changes or replacing
  // the first scene. Keep scalar timing fields, never rows, textures, signals
  // or scene handles. Defer reading Resource Timing until an explicit snapshot.
  function sealRevision871(reason){
    const b=active;
    if(!b||sealed871)return;
    const cols=['defer','later','requestedMs','loadedMs','decodeStartMs','decodeEndMs',
      'objectStartMs','objectMs','firstDrawMs','previewMs','previewDrawMs','failed'];
    const assets={};
    for(const k of ['visitor','leaves','needles','blossoms','bark','barkNormal','importedTrees']){
      const item=b.assets[k]||(k==='importedTrees'?trial:null);
      if(!item)continue;
      const copy=assets[k]={};
      for(const key of cols)copy[key]=item[key];
    }
    const f=feed||{};
    sealed871={reason,until:time(),attempts,
      catalog:{status:f.status,requestedMs:f.requestedMs,headersMs:f.headersMs,
        receivedMs:f.receivedMs,acceptedMs:f.acceptedMs,selectableMs:f.selectableMs,count:f.count},
      book:{assets,screens:b.screens,firstScreenMs:b.firstScreenMs,eighthScreenMs:b.eighthScreenMs,
        lastPanel871:b.lastPanel871,panelCount871:b.panels871?.length||0,
        content871:{...(b.content871||counts871())},canvas871:painted871(b)}};
    for(const remove of b.listeners871||[])remove();
    for(const a of Object.values(b.assets))a.uses.length=0;
    b.cam=null;
    active=first=null;
  }
  const openWorld=scene=>{
    const book={scene,cam:null,later:!!active||!!sealed871,assets:{},screens:0,firstScreenMs:null,eighthScreenMs:null};
    scenes.set(scene,book);if(!book.later)first??=book;return book;
  };
  const local=(book,kind,defer=false)=>book?book.assets[kind]??=Object.assign(row(kind,defer),{later:book.later}):null;
  function stamp(a,key){
    if(a&&a[key]==null){
      a[key]=time();
      if(key==='objectMs'||key==='previewMs')for(const test of a.uses)test();
    }
  }
  function request(a){
    if(a){a.defer=false;stamp(a,'requestedMs')}
  }
  function failed(a){if(a){a.failed=true;for(const test of a.uses)test();a.uses.length=0}}
  function image(a,texture){if(a){a.texture=texture;textures.set(texture,a)}}
  function texture(texture,key){stamp(textures.get(texture),key)}
  function bind(book,mat,rows){
    if(!book||book.later||sealed871||!mat||!rows.length||!rows.every(Boolean)||typeof mat.onBeforeRender!=='function')return;
    // Do this only AFTER the visibility optimiser has inspected the materials.
    // No scene traversal, no change to the GL pipeline, no hook on renderer.render().
    let original=mat.onBeforeRender,own=Object.hasOwn(mat,'onBeforeRender');
    function remove(){
      book.listeners871?.delete(remove);
      if(mat.onBeforeRender!==onBefore)return;
      if(own)mat.onBeforeRender=original;else delete mat.onBeforeRender;
    }
    function interested(a){return !a.failed&&a.firstDrawMs==null&&(a.objectMs!=null||a.previewMs!=null&&a.previewDrawMs==null)}
    function onBefore(r,s,c,g,o,group){
      original.call(this,r,s,c,g,o,group);
      if(s!==book.scene||c!==book.cam||active!==book||!o||!r.info?.render)return;
      const calls=r.info.render.calls,after=o.onAfterRender,has=Object.hasOwn(o,'onAfterRender');
      if(typeof after!=='function')return;
      o.onAfterRender=function drawn(renderer,scene,camera,geometry,material,slot){
        if(this.onAfterRender===drawn){
          if(has)this.onAfterRender=after;else delete this.onAfterRender;
        }
        // r186 increments calls only for submitted geometry, not shader
        // compilation, initTexture, a culled subset or a zero draw range.
        if(renderer===r&&scene===s&&camera===c&&material===mat&&r.info.render.calls>calls){
          const at=time();
          for(const a of rows){
            if(a.failed||a.firstDrawMs!=null)continue;
            if(a.texture){
              const t=a.texture;
              if((t!==mat.map&&t!==mat.normalMap)||!t.image||r.properties?.get?.(t)?.__version!==t.version)continue;
              if(a.objectMs==null){
                if(a.previewMs!=null){a.previewDrawMs??=at;for(const test of a.uses)test()}
                continue;
              }
            }
            if(a.objectMs==null)continue;
            a.firstDrawMs=at;
            if(a.kind==='screen'){
              book.screens++;
              observePanel871(book,a,r,mat,at);
              if(book.screens===1)book.firstScreenMs=at;
              if(book.screens===8)book.eighthScreenMs=at;
            }
            for(const test of a.uses)test();
            a.uses.length=0;
          }
        }
        return after.call(this,renderer,scene,camera,geometry,material,slot);
      };
    }
    const arm=()=>{
      if(sealed871||!rows.some(interested)){remove();return}
      if(mat.onBeforeRender!==onBefore){
        original=mat.onBeforeRender;own=Object.hasOwn(mat,'onBeforeRender');mat.onBeforeRender=onBefore;
        (book.listeners871??=new Set()).add(remove);
      }
    };
    for(const a of rows)if(!a.failed)a.uses.push(arm);
    arm();
  }
  function wire(book,palette,screens,imported){
    if(!book||book.later||sealed871)return;
    const a=book.assets;
    book.content871=counts871();book.panels871=[];
    for(const key of ['leaves','indoorFoliage','shrubFoliage'])bind(book,palette[key],[a.leaves]);
    bind(book,palette.needles,[a.needles]);bind(book,palette.redLeaf,[a.blossoms]);
    for(const key of ['bark','birchBark','oldBark','treeBark'])bind(book,palette[key],[a.bark,a.barkNormal]);
    if(imported&&trial){
      a.importedTrees=trial;
      for(const material of imported.materials||[imported.material])bind(book,material,[trial]);
    }
    for(const screen of screens){
      const part=row('screen');part.objectMs=time();
      part.panel871=screen.texture;part.paint871=picture871(screen.texture);
      book.panels871.push(part.paint871);
      bind(book,screen.material,[part]);
    }
  }
  function use(scene,camera){
    const b=scenes.get(scene);if(!b)return;
    if(active&&active!==b)sealRevision871('world');
    if(sealed871)return;
    b.cam=camera;active=b;
    // The public snapshot never retains project objects or old scenes.
    first=null;
  }
  function dispose(scene){
    const b=scenes.get(scene);if(!b)return;
    if(active===b)sealRevision871('disposed');
    b.cam=null;scenes.delete(scene);if(first===b)first=null;
  }
  function choose(total,count,can,list){
    const now=time(),n=can?Math.min(total,Math.max(0,count)):0;
    if(choiceSeen871&&choices.total!==total)sealRevision871('count');
    if(!sealed871){
      choiceSeen871=true;choices.total=total;choices.selectable=Math.max(choices.selectable,n);
      if(n>0)choices.firstProjectMs??=now;
      if(n>=8)choices.eighthProjectMs??=now;
      if(n===total&&n>0)choices.allProjectsMs??=now;
    }
    const current=list&&byList.get(list);
    if(current&&current===feed&&current.acceptedMs!=null&&can&&total===current.count&&n===total){
      current.status=n?'selectable':'empty';current.selectableMs??=n?now:null;
    }
  }
  function begin(signal){
    ++attempts;
    feed={signal,status:'waiting',requestedMs:null,headersMs:null,receivedMs:null,acceptedMs:null,selectableMs:null,count:null};
  }
  function sent(signal){if(signal&&signal===feed?.signal){feed.status='pending';stamp(feed,'requestedMs')}}
  function headers(signal){if(signal&&signal===feed?.signal)stamp(feed,'headersMs')}
  function received(signal,list){
    if(!signal||signal!==feed?.signal)return;
    byList.set(list,feed);feed.count=list.length;feed.status='received';stamp(feed,'receivedMs');
  }
  function accepted(list){
    if(feed&&byList.get(list)===feed){stamp(feed,'acceptedMs');if(feed.status==='received')feed.status='accepted'}
  }
  function reject(signal,status){
    if(feed&&signal===feed.signal)feed.status=status;
  }
  function cancel(){
    if(feed&&['pending','waiting','received'].includes(feed.status))feed.status='cancelled';
  }
  const localPaths={
    visitor:/\/assets\/visitor-r7\.glb$/,
    leaves:/\/assets\/cc0-botanicals\/leaves(?:-uv1)?\.(?:png|webp)$/,
    needles:/\/assets\/mundo-pine\/diffuse(?:-uv1)?\.(?:png|webp)$/,
    blossoms:/\/assets\/cc0-botanicals\/flowers(?:-uv1)?\.(?:png|webp)$/,
    bark:/\/assets\/cc0-botanicals\/trunk\.jpg$/,
    barkNormal:/\/assets\/cc0-botanicals\/trunk-normal\.jpg$/
  };
  // Read only already completed Resource Timing entries at snapshot time.
  // A late resource may be decoded before its Timing entry becomes visible.
  function transport(k,events,origin,a){
    let candidate,seen=0,remote=false;
    const empty={transferEndMs:null,transferBytes:null};
    if(a?.requestedMs==null||k!=='catalog'&&!localPaths[k])return empty;
    for(const e of events){
      const path=e.name.split(/[?#]/,1)[0];
      if(k==='catalog'){
        if(!path.endsWith('/api/projects.json')||e.startTime+1<a.requestedMs)continue;
      }else if(!path.startsWith(origin+'/')||!localPaths[k].test(path))continue;
      if(a.later&&e.startTime+1<a.requestedMs)continue;
      if(!(e.responseEnd>0)||e.responseStatus>=400)continue;
      if(a.loadedMs!=null&&e.responseEnd>a.loadedMs+1)continue;
      if(a.receivedMs!=null&&e.responseEnd>a.receivedMs+1)continue;
      if(k==='catalog'&&!a.headersMs&&!a.receivedMs)continue;
      if(k!=='catalog'&&a.loadedMs==null&&!(e.responseStatus>=200||e.decodedBodySize>0))continue;
      candidate=e;seen++;remote=!path.startsWith(origin+'/');
    }
    if(seen!==1||remote&&!(candidate.responseStart>0))return empty;
    const size=candidate.transferSize;
    return {transferEndMs:round(candidate.responseEnd),
      transferBytes:Number.isFinite(size)&&(size>0||size===0&&candidate.decodedBodySize>0)?size:null};
  }
  function snapshot(){
    let events=[],origin='';
    try{events=globalThis.performance?.getEntriesByType?.('resource')||[];origin=globalThis.location?.origin||''}catch{}
    const now=time(),book=sealed871?.book||active||first,assets={},pending=[],unseen=[],deferred=[],failed=[];
    const entries=sealed871?events.filter(e=>e.responseEnd<=sealed871.until):events;
    let last=null,required=0;
    const source=book?.assets||{};
    for(const k of ['visitor','leaves','needles','blossoms','bark','barkNormal','importedTrees']){
      const a=source[k]||(k==='importedTrees'&&!sealed871?trial:null);
      if(!a&&k==='importedTrees')continue;
      const r=a||row(k);
      const status=r.failed?'failed':r.defer?'deferred':r.firstDrawMs!=null?'drawn':
        r.objectMs!=null?'unseen':r.loadedMs!=null?'preparing':r.requestedMs!=null?'loading':'pending';
      if(status==='deferred')deferred.push(k);
      else{
        required++;
        if(status==='failed')failed.push(k);
        else if(status==='unseen')unseen.push(k);
        else if(status==='drawn')last=Math.max(last??0,r.firstDrawMs);
        else pending.push(k);
      }
      assets[k]={status,requestedMs:round(r.requestedMs),...transport(k,entries,origin,r),
        loadedMs:round(r.loadedMs),decodeStartMs:round(r.decodeStartMs),decodeEndMs:round(r.decodeEndMs),
        objectStartMs:round(r.objectStartMs),objectMs:round(r.objectMs),firstDrawMs:round(r.firstDrawMs),
        previewMs:round(r.previewMs),previewDrawMs:round(r.previewDrawMs)};
    }
    const catalog871=(f={},attempts,rows)=>({status:f.status||'not-requested',attempts,requestedMs:round(f.requestedMs),headersMs:round(f.headersMs),
      receivedMs:round(f.receivedMs),acceptedMs:round(f.acceptedMs),selectableMs:round(f.selectableMs),
      count:f.count??null,...transport('catalog',rows,origin,f)});
    return {schema:'garden-projects/1',sampledMs:round(now),firstFrameMs:round(frame),
      firstProjectMs:round(choices.firstProjectMs),eighthProjectMs:round(choices.eighthProjectMs),
      allProjectsMs:round(choices.allProjectsMs),selectable:choices.selectable,total:choices.total,
      firstScreenDrawMs:round(book?.firstScreenMs),eighthScreenDrawMs:round(book?.eighthScreenMs),screensDrawn:book?.screens||0,
      lastLocalDrawMs:round(last),allLocalDrawnMs:required&&!pending.length&&!unseen.length&&!failed.length?round(last):null,
      pending,unseen,deferred,failed,assets,
      details:detail871(book,last,required,pending,failed,unseen),
      revision:{sealed:!!sealed871,reason:sealed871?.reason??null,untilMs:round(sealed871?.until),
        latestCatalog:sealed871?catalog871(feed||{},attempts,events):null},
      catalog:catalog871(sealed871?.catalog||feed||{},sealed871?.attempts??attempts,entries)};
  }
  return {snapshot,local,stamp,openWorld,use,wire,choose,dispose,failed,image,texture,request,
    paint871,tracking871:()=>!!active&&!sealed871,replaceCatalog871:()=>sealRevision871('catalog'),
    begin,sent,headers,received,accepted,reject,cancel,
    firstFrame:ms=>{frame??=ms},
    trialStart(){trial=row('importedTrees');request(trial)},
    trialEnd(ok){if(trial){if(ok)stamp(trial,'loadedMs');else failed(trial)}},
    trialBuilt(){stamp(trial,'objectMs')},
    attach(scene,material,asset){if(asset)bind(scenes.get(scene),material,[asset])},
    visitor(scene){return local(scenes.get(scene),'visitor')}};
}
