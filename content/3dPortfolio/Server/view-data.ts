const cityButtonLooks = [
    { id: 'plate', name: 'City button plate', icon: 'M3 5h18v14H3z M7 9h10m-10 5h6' },
    { id: 'roofline', name: 'City button roofline', icon: 'M4 19V9h5m0 10V4h7v15m0-7h4v7M3 19h18' },
    { id: 'console', name: 'City button console', icon: 'M4 6h16M4 12h16M4 18h16M8 3v6m8 0v6m-5 0v6' },
    { id: 'skyline', name: 'City button skyline', icon: 'M3 19V9h5m0 10V4h7v15m0-10h6v10M2 19h20M11 8v1m0 3v1m7 0v1' },
];
const settingsGearPath = 'M9 2h6l.5 3.2 1.5.9 3.1-1.2 3 5.2-2.6 2v1.8l2.6 2-3 5.2-3.1-1.2-1.5.9-.5 3.2H9l-.5-3.2-1.5-.9-3.1 1.2-3-5.2 2.6-2v-1.8l-2.6-2 3-5.2 3.1 1.2 1.5-.9L9 2Zm7 11a4 4 0 1 0-8 0 4 4 0 0 0 8 0Z';
/* Four corners per tooth, with sloped flanks to keep the steel silhouette readable at 72 px. */
const settingsCog = (cx: number, cy: number, teeth: number, root: number, tip: number) => Array.from({ length: teeth }, (_, tooth) =>
  [[-.43, root], [-.23, tip], [.23, tip], [.43, root]].map(([offset, radius]) => {
    const angle = 2 * Math.PI * (tooth + offset) / teeth - Math.PI / 2;
    return (cx + radius * Math.cos(angle)).toFixed(2) + ' ' + (cy + radius * Math.sin(angle)).toFixed(2);
  })
).flat().join('L').replace(/^/, 'M') + 'Z';
const settingsRingPath = settingsCog(36, 36, 18, 30, 34) + 'M60 36a24 24 0 1 0-48 0 24 24 0 1 0 48 0Z';
const cityActionArt = {
  links: [
    '<path d="M37 0h83v42H37z" fill="#263832"/><path d="M55 8h52v29H55Z" fill="#182822" stroke="#bea877" stroke-opacity=".62"/><path d="M51 9h60l-6 10H57Z" fill="#c6a674"/><path d="M65 9l-3 10m15-10-2 10m14-10v10m12-10 2 10" stroke="#894f48" stroke-width="4"/><path d="M63 24h18v13H63zm24 0h14v8H87z" fill="#755641"/><path d="M65 27h14m-7-3v13m18-9h8" stroke="#ffd394" stroke-opacity=".8"/>'
  ],
  stairs: [
    '<path d="M37 0h83v41H36z" fill="#192d37"/><path d="M44 0v41m31-41v41m25-41v41" stroke="#88a8ac" stroke-opacity=".23"/><path d="M30 43L97 5h19L50 43Z" fill="#668488"/><path d="M30 38L96 0m-46 43l66-38" fill="none" stroke="#a9ebdc" stroke-width="1.8"/><path d="M55 34h10v-5h10v-5h10v-5h10v-5h10v-5h11" fill="none" stroke="#c3d1c8" stroke-opacity=".8" stroke-width="1.5"/><path d="M81 5h12m-25 7h12" stroke="#e6ffed" stroke-opacity=".7"/>'
  ],
  gallery: [
    '<path d="M32 0h88v42H32z" fill="#372623"/><path d="M49 8h30v24H49zm34 5h26v17H83z" fill="#382a26" stroke="#ddb67c" stroke-width="2"/><path d="M52 11h24v18H52zm34 5h20v11H86z" fill="#45697b"/><path d="M52 29l8-8 5 4 5-8 6 6v6zm34-3l7-7 7 6 4-2 2 3v1H86z" fill="#86ac92"/><circle cx="70" cy="15" r="2" fill="#ffd8a1"/><path d="M52 34h57M56 3l-5 5m23-5 5 5m20-5 5 9" stroke="#f0c98e" stroke-opacity=".5"/>'
  ],
  about: [
    '<path d="M38 0h82v42H38z" fill="#2c3b4e"/><path d="M55 42V4h53v38" fill="#697789" fill-opacity=".29" stroke="#a2c3db" stroke-opacity=".55"/><path d="M62 9h39v24H62z" fill="#809db2" fill-opacity=".40"/><path d="M69 15h13m-13 5h24m-24 5h18M57 37h48" stroke="#d7eafb" stroke-opacity=".7"/><path d="M49 1h55l13 8" stroke="#97d3ff" stroke-opacity=".45" fill="none"/>'
  ],
  city: [
    '<path d="M27 0h93v42H27z" fill="#1c2a4d"/><circle cx="101" cy="8" r="9" fill="#f3bd8f" fill-opacity=".55"/><path d="M35 42V17h12v10h8V10h13v13h9v-8h8v13h8V19h11v9h8v-6h8v20Z" fill="#486787"/><path d="M48 42V29h12V20h11v11h10V23h14v8h10V20h8v13h7v9Z" fill="#20354c"/><path d="M59 22h3m3-8h2m12 13h3m15-3h4m6-1h4m-56 12h3m12-2h3m14 2h3m18-6h3" stroke="#ffd28d" stroke-width="1.1"/>'
  ],
  close: [
    '<path d="M39 0h81v42H39z" fill="#282b3c"/><path d="M72 4h32v38H72z" fill="#171c2b" stroke="#aa9aab" stroke-opacity=".62"/><path d="M75 5l19 4v30l-19 3z" fill="#736173" stroke="#a493a1" stroke-opacity=".68"/><path d="M96 35h8m-14-12h1" stroke="#f3c4b5" stroke-width="1.6"/><path d="M104 10l16 5m-16 13l16-4" stroke="#a991a8" stroke-opacity=".4"/>'
  ],
  channel: [
    '<path d="M36 0h84v42H36z" fill="#40232a"/><path d="M53 8h61v25H53z" fill="#693540" stroke="#ef9a94" stroke-opacity=".7"/><path d="M58 12h51v17H58z" fill="#2d2029"/><path d="M77 15l13 6-13 6Z" fill="#f0a59d"/><path d="M57 35h54m-51-31h45M60 14v12m45-12v12" fill="none" stroke="#f3a09c" stroke-opacity=".48"/>'
  ],
  reviews: [
    '<path d="M40 1h80v41H40z" fill="#27353d"/><path d="M57 10h34v19H74l-7 6v-6H57zM87 7h23v14h-6v5l-6-5h-7" fill="#55717a" stroke="#9cd1d2" stroke-opacity=".7"/><path d="M63 16h21m-21 6h13m18-9h11" stroke="#d1efeb" stroke-opacity=".64"/>'
  ]
};
type CityAction = keyof typeof cityActionArt;
const cityActionBadges: Partial<Record<CityAction, string>> = {
  gallery: '<path d="M7 10 5 35l29 2 2-25Z" fill="#392923" stroke="#a57750"/><rect x="4" y="5" width="31" height="29" rx="1" fill="#90613e" stroke="#f4dbaa" stroke-width="1.5"/><path d="M8 9h23v21H8Z" fill="#426675" stroke="#e1b481" stroke-width="1.3"/><path d="M9 29l8-10 5 6 4-6 4 5v5Z" fill="#a2bc8e"/><circle cx="25" cy="14" r="2.3" fill="#ffdb9c"/><path d="M4 5l4 4m27-4-4 4M4 34l4-4m27 4-4-4" stroke="#f2bc76"/>',
  close: '<path d="M7 37V6h25v31M5 38h30" fill="#261d2b" stroke="#d5adb7" stroke-width="1.7"/><path d="M8 7l17 4v25L8 39Z" fill="#665264" stroke="#d5adb7" stroke-width="1.5"/><path d="M16 17l6 6m0-6-6 6m6 5h1" fill="none" stroke="#ffdad5" stroke-width="1.6"/>',
  channel: '<path d="M12 7l7 5 6-7M15 38h10" fill="none" stroke="#e8a7a5" stroke-width="1.5"/><rect x="3" y="12" width="33" height="24" rx="4" fill="#6a3540" stroke="#f0a19d" stroke-width="1.6"/><rect x="7" y="16" width="25" height="16" rx="2" fill="#291e2b"/><path d="M17 18l9 6-9 6Z" fill="#ffb5ab"/>',
  reviews: '<path d="M8 7h27v19h-7l-4 5v-5H8Z" fill="#334d57" stroke="#8ebabc" stroke-width="1.3"/><path d="M3 13h25v18H13l-6 5v-5H3Z" fill="#456971" stroke="#b9ece2" stroke-width="1.5"/><path d="M8 20h15m-15 5h10" stroke="#d3f0e7" stroke-width="1.4"/>'
};
const moveBadgeLayer = (x: number, y: number, duration: string) =>
  '<animateTransform attributeName="transform" type="translate" from="0 0" to="' + x + ' ' + y +
  '" dur="' + duration + '" repeatCount="indefinite"/>';
const liveCityBadges: Partial<Record<CityAction, (moving: boolean) => string>> = {
  reviews(moving) {
    const bubble = (i: number, y: number) => {
      const right = i % 2 === 0, x = right ? 17 : 3;
      const fill = right ? "#2d5560" : "#33444f", edge = right ? "#b9ece2" : "#9bc5d4";
      const path = "M" + (x+2) + " " + y + "h15a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-" +
        (right ? "1l-2 2v-2h-12" : "10v2l-2-2h-3") + "a2 2 0 0 1-2-2V" + (y+2) + "a2 2 0 0 1 2-2Z";
      const begin = (i * .56).toFixed(2) + "s";
      const anim = moving ?
        '<animateTransform attributeName="transform" type="translate" values="' + (right ? "6 10" : "-6 10") +
        ';0 0;0 -9;0 -18;0 -27;0 -27" keyTimes="0;.083;.25;.417;.59;1" begin="' + begin + '" dur="3.36s" repeatCount="indefinite"/>' +
        '<animate attributeName="opacity" values="0;1;1;0;0" keyTimes="0;.075;.455;.59;1" begin="' + begin + '" dur="3.36s" repeatCount="indefinite"/>' : "";
      return '<g' + (moving ? ' opacity="0"' : "") + '><path d="' + path + '" fill="' + fill + '" stroke="' + edge + '" stroke-width="1.15"/>' +
        '<path d="M' + (x+4) + ' ' + (y+3.4) + 'h' + (10+i%3) + '" stroke="' + edge + '" stroke-linecap="round"/>' + anim + "</g>";
    };
    return moving ? Array.from({length:6}, (_, i) => bubble(i,30)).join("") : [8,19,30].map((y,i)=>bubble(i,y)).join("");
  },
  links(moving) {
    return '<path d="M5 32h29M8 36h23" fill="none" stroke="#dfbd87" stroke-width="1.5"/>' +
      '<path d="M26 18h4a5 5 0 0 1 0 10h-5" fill="none" stroke="#ecd099" stroke-width="2"/>' +
      '<path d="M8 16h19v8a8 8 0 0 1-8 8h-3a8 8 0 0 1-8-8Z" fill="#8f6650" stroke="#f1d09a" stroke-width="1.6"/>' +
      '<path d="M10 19h15" stroke="#ffe0a6" stroke-opacity=".72"/>' +
      '<g fill="none" stroke="#ffe0b0" stroke-linecap="round"><path d="M14 13c-5-4 4-5 0-9m7 9c-5-4 4-5 0-9"/>' +
      (moving ? '<animate attributeName="opacity" values=".65;1;0;.65" dur="1.7s" repeatCount="indefinite"/>' + moveBadgeLayer(0,-3,'1.7s') : '') + '</g>';
  },
  stairs(moving) {
    const steps = Array.from({length: 9}, (_, i) => {
      const x = -6 + 6 * i, y = 44 - 6 * i;
      return '<path d="M' + x + ' ' + y + 'h9v-2h3"/>';
    }).join('');
    return '<defs><clipPath id="step-well"><path d="M3 32 28 7h8v8L13 39H3Z"/></clipPath></defs>' +
      '<path d="M2 32 28 6h9v10L13 40H2Z" fill="#172c3a" stroke="#77abae" stroke-width="1.25"/>' +
      '<g clip-path="url(#step-well)"><g fill="none" stroke="#b6e2d5" stroke-width="1.55">' + steps +
      (moving ? moveBadgeLayer(6, -6, '.43s') : '') + '</g></g>' +
      '<path d="M3 31 28 6h8m-23 32L35 16M5 38h7" fill="none" stroke="#cbfff0" stroke-width="1.7"/>' +
      '<path d="M2 39h10m17-35h7" stroke="#eac88c" stroke-width="1.4"/>';
  },
  city(moving) {
    const windows = [[8,21],[8,27],[8,32],[17,11],[22,11],[17,17],[22,17],[17,23],[22,23],[17,29],[22,29],[31,17],[31,23],[31,29]];
    return '<path d="M3 38V16h10v5h2V5h11v14h3v-6h8v25Z" fill="#253b5b" stroke="#accee9" stroke-width="1.4"/>' +
      windows.map(([x, y], i) => {
        const idle = i % 3 === 0 ? '.35' : '.85';
        const glow = (i % 3 === 0 || i % 5 === 0) && moving
          ? '<animate attributeName="opacity" values="' + idle + ';' + (i % 3 === 0 ? '1' : '.22') + ';' + idle +
            '" keyTimes="0;.48;1" begin="' + (i * .17).toFixed(2) + 's" dur="' + (2.1 + (i % 4) * .63).toFixed(2) + 's" repeatCount="indefinite"/>'
          : '';
        return '<rect x="' + x + '" y="' + y + '" width="2.55" height="3" rx=".35" fill="' +
          (i % 4 === 0 ? '#a9d8fa' : '#ffd28c') + '" opacity="' + idle + '">' + glow + '</rect>';
      }).join('') +
      '<path d="M2 38h36v2H2Z" fill="#26374c" stroke="#a9c5df"/>';
  },
  about(moving) {
    const code = '<path d="M9 10h5m5 0h8M12 14h10m-9 4h5m3 0h9M11 22h12m3 0h4" fill="none" stroke="#9be0ca" stroke-width="1.25"/>' +
      '<path d="M10 14h2m12 0h6M9 18h3m13 4h2M15 10h3" stroke="#ffc376" stroke-width="1.25"/>';
    return '<defs><clipPath id="code-screen"><rect x="7" y="8" width="25" height="17" rx="1"/></clipPath></defs>' +
      '<path d="M16 30h7v5l5 3H11l5-3Z" fill="#415469" stroke="#a7cdde" stroke-width="1.1"/>' +
      '<rect x="3" y="4" width="33" height="26" rx="3" fill="#30495d" stroke="#c3e3ed" stroke-width="1.5"/>' +
      '<rect x="7" y="8" width="25" height="17" rx="1" fill="#142634"/>' +
      '<g clip-path="url(#code-screen)"><g>' + code + '<g transform="translate(0 16)">' + code + '</g>' +
      (moving ? moveBadgeLayer(0, -16, '1.8s') : '') + '</g></g><circle cx="31" cy="27.5" r=".95" fill="#a9ebbf"/>';
  }
};
const cityActionSvg = (view: string, body: string) => 'url("data:image/svg+xml,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + view + '">' + body + '</svg>') + '")';
/* Each sign has a silhouette borrowed from its subject, with the same inset and edge light. */
const actionHousings = {
  stairs: ['M2 32L29 5H135L148 16V35L138 45H12L2 40Z','#83bbba','#26394a'],
  gallery: ['M2 8L10 3H138L148 10V40L140 47H10L2 41Z','#dfb984','#382c30'],
  about: ['M2 13L12 5H138L148 15V37L138 45H12L2 36Z','#9fbddd','#2b384b'],
  city: ['M2 20H8V11H17V6H26V12H33V5H137L148 16V36L137 45H11L2 37Z','#9fbfe4','#25334e'],
  close: ['M2 15L12 5H135L148 16V35L135 45H12L2 37Z','#bca2b6','#372e43'],
  channel: ['M2 15Q2 6 13 5H135Q148 5 148 16V34Q148 45 136 45H13Q2 45 2 34Z','#df9e99','#432d38'],
  links: ['M2 19L11 7H23L30 4H135L148 16V35L138 45H12L2 36Z','#d4b28b','#303c37'],
  reviews: ['M2 14L12 5H138L148 15V36L138 44H24L13 48V44L2 36Z','#94c0c5','#2a3d48']
};
// Only the subject behind the label moves; the shared frame stays still.
const pulseHousingLight = (values: string, duration: number, begin = 0) =>
  '<animate attributeName="opacity" values="' + values + '" dur="' + duration + 's" begin="' + begin + 's" repeatCount="indefinite"/>';
const liveCityHousing: Partial<Record<CityAction, string>> = {
  city: [[59,22],[64,14],[78,20],[94,20],[105,23],[65,34],[85,32],[100,34],[111,33]].map(([x,y],i) =>
    '<rect x="' + x + '" y="' + y + '" width="2.7" height="1.8" rx=".38" fill="#ffd47f" opacity=".22">' +
    pulseHousingLight(".18;.95;.86;.22", 1.8 + (i % 5) * .44, i * .17) + '</rect>').join(""),
  stairs: '<g clip-path="url(#housing-escalator)"><g fill="none" stroke="#dcfff2" stroke-width="1.4" opacity=".88">' +
    Array.from({length:10},(_,i)=>'<path d="M' + (28 + i * 10) + ' ' + (45-i*5.7).toFixed(1) + 'h16v-2.5"/>').join("") +
    moveBadgeLayer(10,-5.7,".65s") + '</g></g>',
  about: '<g clip-path="url(#housing-terminal)"><g stroke="#c1f8d6" stroke-width="1.35" opacity=".82" fill="none">' +
    Array.from({length:8},(_,i)=>'<path d="M66 ' + (8 + 5*i) + 'h' + [17,13,28,21][i%4] + '"/>').join("") +
    moveBadgeLayer(0,-20,"2.8s") + '</g></g>',
  close: '<path d="M91 7L103 10V37L91 40Z" fill="#ffb196" opacity="0">' +
    pulseHousingLight("0;.4;.12;0", 2.4) + '</path><circle cx="96" cy="24" r="1.25" fill="#ffead2">' +
    pulseHousingLight(".5;1;.65;.5",2.4) + '</circle>',
  channel: '<g opacity=".82"><path d="M59 29h52" stroke="#9e6673" stroke-width="1.6"/><path d="M59 29h0" stroke="#ffc2a3" stroke-width="1.65">' +
    '<animate attributeName="d" values="M59 29h0;M59 29h52;M59 29h52" keyTimes="0;.86;1" dur="3s" repeatCount="indefinite"/></path></g>',
  reviews: [[66,15],[93,10],[74,21]].map(([x,y],i)=>
    '<circle cx="' + x + '" cy="' + y + '" r="1.7" fill="#d2fff5" opacity=".18">' +
    pulseHousingLight(".12;.9;.2;.12",1.65,i*.44) + '</circle>').join(""),
  links: '<path d="M66 20h8l6 17H59Z" fill="#ffd995" opacity=".12">' + pulseHousingLight(".1;.5;.25;.1",2.8) + '</path>' +
    '<path d="M94 21h7l5 12H88Z" fill="#ffe4ac" opacity=".13">' + pulseHousingLight(".12;.5;.2;.12",2.8,.7) + '</path>'
};
const liveHousingDefs: Partial<Record<CityAction, string>> = {
  stairs: '<clipPath id="housing-escalator"><path d="M30 43L97 5h19L50 43Z"/></clipPath>',
  about: '<clipPath id="housing-terminal"><path d="M62 9h39v24H62z"/></clipPath>'
};
function cityActionHousing(name: CityAction, scene: string, moving = false) {
  const [outline, edge, metal] = actionHousings[name];
  const inner = 'M13 21L31 11H133L141 18V32L133 39H14L8 34V27Z';
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 150 50" preserveAspectRatio="none">' +
    '<defs><linearGradient id="frame" x2="0" y2="1"><stop stop-color="' + edge +
    '"/><stop offset=".18" stop-color="' + metal + '"/><stop offset=".67" stop-color="#111824"/><stop offset="1" stop-color="' + metal + '"/></linearGradient>' +
    '<linearGradient id="glass"><stop stop-color="#0d1724"/><stop offset=".52" stop-color="#101927" stop-opacity=".87"/><stop offset="1" stop-color="#151a25" stop-opacity=".25"/></linearGradient>' +
    '<clipPath id="window"><path d="' + inner + '"/></clipPath>' +
    (moving && name === "gallery" ? '<linearGradient id="gallery-glint"><stop stop-color="#ffe4af" stop-opacity="0"/><stop offset=".5" stop-color="#ffe4af" stop-opacity=".58"/><stop offset="1" stop-color="#ffe4af" stop-opacity="0"/></linearGradient><clipPath id="gallery-pictures"><path d="M49 8h30v24H49zm34 5h26v17H83z"/></clipPath>' : "") + (moving ? liveHousingDefs[name] ?? "" : "") + "</defs>" +
    '<path d="' + outline + '" fill="url(#frame)" stroke="' + edge + '" stroke-width="1.15"/>' +
    '<path d="' + inner + '" fill="#1a2434"/>' +
    '<g clip-path="url(#window)"><g opacity=".8" transform="translate(24 4)">' + scene +
    (moving && name === 'gallery' ? '<g clip-path="url(#gallery-pictures)"><path d="M33 5h17l-8 30H25z" fill="url(#gallery-glint)">' + moveBadgeLayer(82,0,'2.6s') + '</path></g>' : '') + (moving ? liveCityHousing[name] ?? '' : '') + '</g>' +
    '<rect x="7" y="10" width="136" height="31" fill="url(#glass)"/>' +
    '<path d="M37 13H132M40 37h89" stroke="' + edge + '" stroke-opacity=".31" stroke-width=".8"/></g>' +
    '<path d="' + inner + '" fill="none" stroke="' + edge + '" stroke-opacity=".68" stroke-width=".85"/>' +
    '<path d="M7 33L14 38H36M42 8H132L142 17" fill="none" stroke="' + edge + '" stroke-opacity=".55" stroke-width=".7"/>' +
    '<path d="M136 22h3m-3 3h3m-3 3h3" stroke="' + edge + '" stroke-opacity=".68" stroke-width=".75"/></svg>';
}
const cityRoofFrame = `<svg class="city-roof-frame" viewBox="0 0 220 70" preserveAspectRatio="none" aria-hidden="true" focusable="false">
  <path class="city-roof-rim" d="M5 64V37H2V25H7V17H20V11H28V17H38V8H51V14H61V17H166V12H176V6H188V13H197V17H211V27H217V43H212V64Z"/>
  <path class="city-roof-inset" d="M10 59V39M10 20H207M207 39V59H10"/>
  <path class="city-roof-distance" d="M12 58V42H22V37H32V44H44V34H53V39H66V45H78V36H93V45H111V39H127V46H141V36H157V42H169V32H181V39H192V35H207V58Z"/>
  <path class="city-roof-near" d="M12 59V49H24V44H37V51H55V45H73V53H91V47H106V51H128V45H143V52H156V44H172V48H187V42H202V48H207V59Z"/>
  <path class="city-roof-windows" d="M18 53h3m8-3h3m27 0h3m4 0h3m28 0h3m32 0h3m24-1h3m4 0h3m21-2h3m5 5h3"/>
</svg>`;
const actionSelectors: Record<CityAction, string> = {
    stairs: '.city-interior-stair', gallery: '.city-control--gallery', about: '.city-control--about',
    city: '#leave-building', close: ':is(.city-exhibit-close, .city-control--close)',
    channel: '.city-control--channel', reviews: '.city-control--reviews', links: '.city-control--links'
};

// The drawing is identical for every request; prepare it once, not while rendering each page.
const cityActionStyles = (Object.keys(cityActionArt) as CityAction[]).map(name => {
    const [scene] = cityActionArt[name];
    const liveBadge = liveCityBadges[name];
    const badge = liveBadge?.(false) ?? cityActionBadges[name] ?? '';
    return [
        actionSelectors[name] + ' {',
        '  --city-action-housing: url("data:image/svg+xml,' + encodeURIComponent(cityActionHousing(name, scene)) + '");',
        '  --city-action-housing-live: url("data:image/svg+xml,' + encodeURIComponent(cityActionHousing(name, scene, true)) + '");',
        '  --city-action-badge: ' + cityActionSvg('0 0 39 43', badge) + ';',
        ...(liveBadge ? ['  --city-action-badge-live: ' + cityActionSvg('0 0 39 43', liveBadge(true)) + ';'] : []),
        '}'
    ].join('\n');
}).join('\n');

export const cityViewOptions = {
    cityButtonLooks,
    cityRoofFrame,
    cityActionStyles,
    settingsGearPath,
    settingsRingPath,
    settingsPinionPaths: [
        settingsCog(56, 35, 12, 12.5, 15),
        settingsCog(80, 41, 10, 10.1, 12.5),
        settingsCog(98, 31, 8, 8, 10),
    ],
} as const;
