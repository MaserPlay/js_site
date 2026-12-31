// A route, dial or card must remain recognisable while remote media is absent.
// Only local geometry and colour constants go into the SVG. No API data in markup.
const marks = {
  'garden-notice': ['#ffce8f', 'M5 13h7l12-6v18l-12-6H5Zm7 0v6m-4 1 2 6h4l-2-6m15-7q3 3 0 6'],
  'garden-video': ['#ff96ac', 'M5 11q0-4 4-4h14q4 0 4 4v10q0 4-4 4H9q-4 0-4-4Zm9 1v8l6-4Z'],
  'garden-update': ['#9cf0d7', 'M7 12a10 10 0 0 1 18 0m0-5v6h-6M25 20a10 10 0 0 1-18 0m0 5v-6h6m1-3h4m-2-2v4'],
  quickvox: ['#77d9ff', 'M6 13v6m5-10v14m5-18v22m5-17v12m5-9v6'],
  FenesyyySupport: ['#a1bdff', 'M6 18v-3a10 10 0 0 1 20 0v5q0 6-6 6h-3M6 15h4v7H8a2 2 0 0 1-2-2zm20 0h-4v7h2a2 2 0 0 0 2-2z'],
  ArcadeGames: ['#ffd574', 'M9 10h14q3 0 4 9t-6 2l-1-1h-8l-1 1q-7 7-6-2t4-9Zm0 5h5m-2.5-2.5v5M20 16h.2m2.3-3h.2'],
  EscapeFromLava: ['#ffa072', 'M5 25 13 10h6l8 15ZM10 16l4 1 2-2 2 3 4-1M16 6V4m4 3 2-2m-10 2-2-2'],
  Appai: ['#d5afff', 'M14 6q1 10 10 11-9 1-10 10-1-9-10-10Q13 16 14 6Zm9-2v7m-3.5-3.5h7'],
  FlaskSite: ['#91f3d9', 'M27 16a11 11 0 1 1-22 0 11 11 0 1 1 22 0ZM5 16h22M16 5q-9 11 0 22 9-11 0-22Z'],
  Chtgptforpers: ['#ff9fb1', 'M5 11q0-4 4-4h14q4 0 4 4v8q0 4-4 4h-8l-6 4v-4q-4 0-4-4Zm6 4h.1m4.9 0h.1m4.9 0h.1']
};
const generic = ['#d6c9ff', 'M16 5 5 11l11 6 11-6Zm-11 11 11 6 11-6m-22 5 11 6 11-6'];
const art = new Map();
function emblem(project, label = '') {
  const [accent, d] = Object.hasOwn(marks, project.id) ? marks[project.id] : generic;
  const key = accent + '|' + label;
  if (art.has(key)) return art.get(key);
  const image = label ? '512 288' : '32 32', pose = label ? 'translate(224 88) scale(2)' : 'scale(1)';
  const caption = label ? '<text x="256" y="188" fill="#edeaff" font-family="sans-serif" font-size="16" text-anchor="middle">' + label + '</text>' : '';
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + image +
    '"><defs><linearGradient id="a" x2=".78" y2="1"><stop stop-color="' + accent +
    '"/><stop offset=".9" stop-color="#292041"/></linearGradient></defs><rect width="100%" height="100%" rx="8" fill="#19162e"/>' +
    '<rect width="100%" height="100%" rx="8" fill="url(#a)" opacity=".42"/><path transform="' + pose + '" d="' + d +
    '" fill="none" stroke="' + accent + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>' + caption + '</svg>';
  const uri = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  art.set(key, uri);
  return uri;
}
// Loading a banner is optional until the ribbon or its dialog is visible.
// The small-screen entry uses the built-in bell, never an invisible request.
export function announcementIcon(record, index) {
  const id = index === 0 ? 'garden-notice' : index === 1 ? 'garden-video' : 'garden-update';
  return projectIcon({ id, ico: record.image || '' }, false, true);
}

/* media retention 872 */
const owners872=new WeakMap(),photos872=new WeakMap(),failures872=new Map();
let retry872=0;
const revision872=p=>[p.id,p.createdAt,p.updatedAt];
const badgeKey872=(p,preview)=>JSON.stringify([revision872(p),p.ico,p.image,preview,preview?p.name:null]);
const displayKey872=(p,url)=>JSON.stringify([revision872(p),url]);
function blocked872(k) {
  const until=failures872.get(k);
  if(!until)return false;
  if(performance.now()<until)return true;
  failures872.delete(k);return false;
}
function miss872(k){
  if(failures872.size>=48)failures872.delete(failures872.keys().next().value);
  failures872.set(k,performance.now()+3500);
}
export function resetMarks872(){retry872++;failures872.clear()}
export function keepMark872(node,p,preview=false){
  const row=owners872.get(node);
  if(!row||!node.hasAttribute('src')||node.dataset.owner!==String(p.id)||
     row.key!==badgeKey872(p,preview))return false;
  if(row.alternate||node.dataset.gardenMark==='fallback')return row.retry===retry872 && blocked872(row.failed);
  return true;
}

const mediaDeadline = 30000;
const timers = new WeakMap();
export function projectIcon(project, preview = false, whenVisible = false) {
  const badge = new Image(), row872={key:badgeKey872(project,preview),retry:retry872};
  owners872.set(badge,row872);
  const src = preview ? project.image || project.ico : project.ico || project.image;
  badge.alt = preview ? project.name : '';
  badge.dataset.gardenMark = src ? 'pending' : 'absent';
  badge.dataset.owner = project.id;
  badge.src = emblem(project);
  // Replace with the already loaded node, never re-fetch an uncached URL.
  // Clearing src or replacing this placeholder invalidates even a late callback.
  const current = () => badge.isConnected && badge.hasAttribute('src');
  function load(url, plain872=false, budget872=mediaDeadline) {
    const failure=displayKey872(project,url);
    if(!whenVisible && blocked872(failure)){
      if(preview && project.ico && project.ico!==url){row872.failed=failure;return load(project.ico)}
      row872.failed=failure;badge.dataset.gardenMark='fallback';return;
    }
    const image = new Image();
    // Match the cache partition only after this icon has proven anonymous pixel access.
    const ref=project.iconImage;let verified872=false;
    if(!plain872&&!whenVisible&&ref?.complete&&ref.naturalWidth>1&&ref.naturalHeight>1&&ref.crossOrigin==='anonymous'){
      try{verified872=ref.src===new URL(url,document.baseURI).href}catch{}
    }
    const started872=verified872?performance.now():0;
    if(verified872)image.crossOrigin='anonymous';
    image.alt = badge.alt;
    image.decoding = 'async';
    // Ordinary display requests, including retries after CORS errors, still work when the host
    // doesn't grant pixel access to a 3D canvas.
    let settled = false;
    const timer = setTimeout(() => finish(false, true), budget872);
    const finish = (ok, expired = false) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      image.onload = image.onerror = null;
      if (expired) image.removeAttribute('src');
      if (!current()) return;
      if (ok && image.naturalWidth > 1 && image.naturalHeight > 1) {
        image.dataset.gardenMark = preview && url === project.image ? 'photo' : 'icon';
        image.dataset.owner = project.id;
        row872.alternate=preview && url!==src;
        failures872.delete(failure);owners872.set(image,row872);
        if (badge.id) image.id = badge.id;
        badge.replaceWith(image);
      } else if (preview && project.ico && project.ico !== url) {
        load(project.ico);
      } else {
        badge.dataset.gardenMark = 'fallback';
        if (expired) badge.dataset.expired = 'true';
      }
    };
    image.onload = () => {
      if (image.decode) image.decode().then(() => finish(true), () => finish(image.complete));
      else finish(true);
    };
    image.onerror = () => {
      if(verified872&&!settled){
        settled=true;clearTimeout(timer);image.onload=image.onerror=null;
        const remaining=budget872-(performance.now()-started872);
        if(current()&&badgeKey872(project,preview)===row872.key){if(remaining>0)load(url,true,remaining);else badge.dataset.gardenMark='fallback'}
        return;
      }
      if(!settled && !whenVisible && current() && row872.retry===retry872 &&
         badgeKey872(project,preview)===row872.key){row872.failed=failure;miss872(failure)}
      finish(false);
    };
    image.src = url;
  }
  if (src && whenVisible && typeof IntersectionObserver !== 'undefined') {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      if (current()) load(src);
    });
    observer.observe(badge);
  } else if (src) load(src);
  return badge;
}

// Keep the gallery element itself. Zoom, focus, gestures and animations own it.
export function projectPhoto(img, project, src, alt, ru) {
  const url = src || '';
  const key872=displayKey872(project,url);
  if (photos872.get(img)?.key===key872 && img.dataset.gardenUrl === url && img.dataset.owner === project.id && img.dataset.photoState) {
    if (img.dataset.photoState !== 'fallback') img.alt = alt;
    return false;
  }
  clearTimeout(timers.get(img));
  timers.delete(img);
  const current872={key:key872,done:false};photos872.set(img,current872);
  img.dataset.gardenUrl = url;
  img.dataset.owner = project.id;
  img.dataset.photoState = 'pending';
  img.alt = alt;
  const label = ru ? 'Изображение недоступно' : 'Image unavailable';
  const settle = (ok, expired = false) => {
    if(current872.done||photos872.get(img)!==current872)return;
    if (url && ((!expired && !img.complete) || img.getAttribute('src') !== url)) return;
    clearTimeout(timers.get(img));
    timers.delete(img);
    current872.done=true;
    img.style.removeProperty('background-image');
    img.onload = img.onerror = null;
    if (ok && img.naturalWidth > 1 && img.naturalHeight > 1) {
      failures872.delete(key872);
      img.dataset.photoState = 'photo';
    } else {
      img.dataset.photoState = 'fallback';
      img.alt = project.name + ' · ' + label;
      img.src = emblem(project, label);
    }
  };
  img.onload = () => settle(true);
  img.onerror = () => settle(false);
  if (url) {
    const wait = ru ? 'Загрузка изображения' : 'Loading image';
    img.style.backgroundImage = 'url("' + emblem(project, wait) + '")';
    timers.set(img, setTimeout(() => settle(false, true), mediaDeadline));
    img.src = url;
  } else settle(false);
  return true;
}

// Canvas consumers only. Nothing from an ordinary display request can become
// a GPU texture. Keep just weak references to previously decoded public art.
// Each consumer has its own deadline. A cancelled consumer never stops its peers.
const decoded872=new Map(), waiting872=new Map();
function artKey872(p,url){
 return JSON.stringify([p?.id,p?.createdAt,p?.updatedAt,url]);
}
function recordArt872(k,value){
 if(decoded872.size>=48)decoded872.delete(decoded872.keys().next().value);
 decoded872.set(k,value);
}
export function retryArt872(){for(const [k,r] of decoded872)if(r.missed)decoded872.delete(k)}
export function receiveArt872(p,url,accept,fail,budget=30000) {
 const k=artKey872(p,url);
 const prior=decoded872.get(k);
 const ready=prior?.ref?.deref();
 const missed=prior?.missed>performance.now();
 let address='';if(ready)try{address=new URL(url,document.baseURI).href}catch{}
 if(missed||ready?.complete&&ready.naturalWidth>1&&ready.naturalHeight>1&&
      ready.crossOrigin==='anonymous'&&ready.src===address){
   let cancelled=false;
   queueMicrotask(()=>{if(!cancelled){if(missed)fail(false);else accept(ready)}});
   return ()=>{cancelled=true};
 }
 if(prior)decoded872.delete(k);
 let r=waiting872.get(k),start=!r;
 if(start){
   const image=new Image();image.crossOrigin='anonymous';image.decoding='async';
   r={image,users:new Set()};
   waiting872.set(k,r);
   const finish=ok=>{
     if(waiting872.get(k)!==r)return;
     waiting872.delete(k);image.onload=image.onerror=null;
     const valid=ok&&image.naturalWidth>1&&image.naturalHeight>1;
     if(!valid)recordArt872(k,{missed:performance.now()+4500});
     else if(typeof WeakRef==='function')recordArt872(k,{ref:new WeakRef(image)});
     for(const notify of r.users)notify(valid?image:null);
     r.users.clear();
   };
   image.onload=()=>finish(true);image.onerror=()=>finish(false);
 }
 let active=true;
 function drop(){
   active=false;
   if(!r.users.delete(notify))return;
   clearTimeout(timer);
   if(!r.users.size&&waiting872.get(k)===r){
     waiting872.delete(k);r.image.onload=r.image.onerror=null;r.image.removeAttribute('src');
   }
 }
 function notify(image){
   clearTimeout(timer);
   queueMicrotask(()=>{if(active){if(image)accept(image);else fail(false)}});
 }
 const timer=setTimeout(()=>{drop();fail(true)},budget);
 r.users.add(notify);
 if(start)r.image.src=url;
 return drop;
}
export function paintArt872(project,source,draw) {
 return receiveArt872(project,source,draw,()=>{});
}
export function awaitArt872(project,source,bind){
 return new Promise((resolve,reject)=>{
    const stop=receiveArt872(project,source,resolve,expired=>reject(expired));
    bind(()=>{stop();reject(false)});
 });
}
