// সার্ভিস ওয়ার্কার: অ্যাপের ডিজাইন ও কোড ফোনে জমা রাখে, যাতে
//  • ইন্টারনেট না থাকলেও অ্যাপ খোলে (শেষবার যে ভার্সন নামানো হয়েছিল সেটা)
//  • ইন্টারনেট থাকলে খোলার সময় সর্বশেষ ভার্সন আসে (Play Store আপডেট ছাড়াই)
// শুধু এই সাইটের নিজের ফাইল জমা রাখা হয়; Supabase-এর ডেটা বা লগইন কখনো জমা রাখা হয় না।
const SHELL = 'au-shell-v1', ASSETS = 'au-assets-v1', IMGS = 'au-img-v1', SEGC = 'au-seg-v1', MAX_ASSETS = 220, MAX_IMGS = 9000;
// নেট-ছাড়া অ্যাপ: সব মিলিয়ে ফোনে সর্বোচ্চ ১ GB (মালিকের নির্দেশ); ছাড়ালে সবচেয়ে পুরোনো ছবি আগে মুছে
const LIMIT = 1024 * 1024 * 1024;

// শুরুতেই অ্যাপের মূল পাতা আর "ইন্টারনেট নেই" পাতা জমা রাখা, যাতে কখনো খালি ভুলের পাতা (net::ERR_FAILED) না আসে
// নতুন ভার্সন আগে থেকে নামিয়ে রাখা: মূল পাতা + তার সব কোড/ডিজাইনের ফাইল। সব নামলে তবেই মূল পাতা বদলায়,
// যাতে অর্ধেক নামা ভার্সন কখনো খোলে না। পরের বার অ্যাপ খুললে সাথে সাথে নতুনটা।
async function prefetchShell() {
  const res = await fetch('./', { cache: 'no-store' }); if (!res.ok) throw new Error('shell');
  const html = await res.clone().text(), a = await caches.open(ASSETS);
  const urls = [...new Set([...html.matchAll(/(?:src|href)="([^"]*\/assets\/[^"]+)"/g)].map(m => new URL(m[1], self.location.href).href))];
  await Promise.all(urls.map(async u => { if (await a.match(u)) return; const r = await fetch(u); if (!r.ok) throw new Error('asset'); await a.put(u, r); }));
  const c = await caches.open(SHELL); await c.put('./', res);
  trim(a);
}
self.addEventListener('install', e => e.waitUntil((async () => {
  try {
    const c = await caches.open(SHELL);
    await fetch('./offline.html', { cache: 'no-store' }).then(r => r.ok && c.put('./offline.html', r)).catch(() => {});
    await prefetchShell();
  } catch { /* পরে আবার */ }
  self.skipWaiting();
})()));
// অ্যাপ নতুন ভার্সন পেলে পেছনে নামিয়ে রাখতে বলে
self.addEventListener('message', e => { if (e.data === 'prefetch') e.waitUntil(prefetchShell().then(() => e.source?.postMessage?.('prefetched')).catch(() => {})); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![SHELL, ASSETS, IMGS, SEGC].includes(k)) await caches.delete(k);
  await self.clients.claim();
})()));

const timeout = (ms, p) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

async function trim(cache, max = MAX_ASSETS) {
  const keys = await cache.keys();
  // প্রতিটা আপডেটে নতুন নামের ফাইল (main/lazy/css…) আসে, পুরনোগুলো ফোনে পড়ে থাকত (কয়েক ডজন আপডেটে ১০০ MB-র বেশি)।
  // একই ফাইলের (নাম থেকে হ্যাশ বাদ) শুধু শেষ ২টা রাখা: নতুনটা আর এখন যেটা চলছে
  const grp = new Map(), drop = [];
  for (const k of keys) { const n = new URL(k.url).pathname.split('/').pop().replace(/-[A-Za-z0-9_-]{8}(\.[a-z0-9]+)$/i, '$1'); if (!grp.has(n)) grp.set(n, []); grp.get(n).push(k); }
  for (const l of grp.values()) drop.push(...l.slice(0, -2));
  for (const k of drop) await cache.delete(k);
  const left = keys.filter(k => !drop.includes(k));
  for (let i = 0; i < left.length - max; i++) await cache.delete(left[i]);
}

// ছবির জমা রাখার চাবি: সাইন করা লিংকের টোকেন প্রতিবার বদলায়, তাই টোকেন বাদ দিয়ে
const imgKey = url => { if (!/\/object\/sign\//.test(url.pathname)) return url.href; const u = new URL(url.href); u.searchParams.delete('token'); return u.href; };
let imgPuts = 0;
async function imgFetch(url, req) {
  const cache = await caches.open(IMGS), key = imgKey(url), hit = await cache.match(key);
  if (hit) return hit;
  try {
    // CORS দিয়ে আনা (আকার ঠিকমতো গোনা যায়); না হলে সাধারণভাবে
    let res; try { res = await fetch(url.href, { mode: 'cors', credentials: 'omit' }); } catch { res = await fetch(req); }
    if (res.ok || res.type === 'opaque') cache.put(key, res.clone()).then(() => { if (++imgPuts % 40 === 0) imgTrim(); }).catch(() => imgTrim(true));
    return res;
  } catch { return Response.error(); }
}
async function imgTrim(force) {
  const cache = await caches.open(IMGS), keys = await cache.keys();
  let drop = Math.max(0, keys.length - MAX_IMGS);
  const est = await navigator.storage?.estimate?.().catch(() => null);
  if (force || (est && est.usage > LIMIT * 0.95)) drop = Math.max(drop, Math.ceil(keys.length * 0.15));
  for (let i = 0; i < drop; i++) await cache.delete(keys[i]);
}
// অ্যাপ বলে: এই ছবিগুলো আগে থেকে নামিয়ে রাখো (শুধু ওয়াই-ফাইতে পাঠায়)
let warming = false;
async function imgWarm(urls) {
  if (warming) return; warming = true;
  try {
    const cache = await caches.open(IMGS), list = urls.slice(0, 400);
    for (let i = 0; i < list.length; i += 3) {
      const est = await navigator.storage?.estimate?.().catch(() => null); if (est && est.usage > LIMIT * 0.9) break;
      await Promise.all(list.slice(i, i + 3).map(async u => {
        try { const url = new URL(u); if (await cache.match(imgKey(url))) return; const r = await fetch(url.href, { mode: 'cors', credentials: 'omit' }); if (r.ok) await cache.put(imgKey(url), r); } catch { /* পরে */ }
      }));
    }
  } finally { warming = false; }
}
self.addEventListener('message', e => { if (e.data?.type === 'warm' && Array.isArray(e.data.urls)) e.waitUntil(imgWarm(e.data.urls)); });

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  // পোস্ট/প্রোফাইল/মেসেজের ছবি (Supabase স্টোরেজ): একবার দেখা (বা ওয়াই-ফাইতে আগে নামানো) ছবি নেট ছাড়াও দেখা যায়
  const isPub = /\/storage\/v1\/object\/public\//.test(url.pathname), isSign = /\/storage\/v1\/object\/sign\//.test(url.pathname) && req.destination === 'image';
  // Clips ভিডিও: ফোনে জমা নয়, সরাসরি (টুকরো টুকরো চলে, range request)
  if (isPub && (url.pathname.includes('/public/clips/') || req.destination === 'video' || req.headers.has('range'))) return;
  if (req.method === 'GET' && url.origin !== self.location.origin && (isPub || isSign)) {
    e.respondWith(imgFetch(url, req));
    return;
  }
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/sw.js')) return;   // সবসময় সার্ভার থেকে

  // পাতা খোলা (নেটিভ অ্যাপের মতো): ফোনে রাখা কপি দিয়ে সাথে সাথে খোলে, নেটের অপেক্ষা নেই।
  // পেছনে সার্ভার থেকে নতুনটা নামিয়ে রাখে, পরের বার খোলার সময় সেটা। (?v= দিয়ে খোলা হলে, মানে আপডেট চালু করতে, আগে সার্ভার)
  // শুধু অ্যাপের মূল পাতা (/ বা index.html) ফোনে রাখা কপি থেকে; privacy.html-এর মতো আলাদা পাতা নিজের ফাইলই খুলবে
  const appPage = /\/(index\.html)?$/.test(url.pathname) && !/\/bd\//.test(url.pathname);   // /bd/ = সার্চের স্থির পাতা, অ্যাপ নয়
  if (req.mode === 'navigate' && appPage) {
    e.respondWith((async () => {
      const cache = await caches.open(SHELL), saved = await cache.match('./');
      if (saved && !url.searchParams.has('v')) { e.waitUntil(prefetchShell().catch(() => {})); return saved; }
      const net = fetch(req, { cache: 'no-store' }).then(res => { if (res.ok) cache.put('./', res.clone()); return res; });
      try {
        return saved ? await timeout(4000, net) : await net;
      } catch {
        if (saved) return saved;
        try { return await timeout(8000, net); } catch { /* সত্যিই নেট নেই */ }
        return (await cache.match('./offline.html')) || new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;display:grid;place-items:center;min-height:90vh;text-align:center"><div><h2>ইন্টারনেট সংযোগ নেই</h2><p>সংযোগ ফিরলে আবার চেষ্টা করুন</p><button onclick="location.reload()" style="padding:10px 24px;border:0;border-radius:10px;background:#2f74c9;color:#fff;font-size:16px">আবার চেষ্টা করুন</button></div></body>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  // সবুজ পর্দার সরঞ্জাম (/seg/, বড় ফাইল): একবার নামানো, তারপর ফোনের জমা থেকে (বারবার নামায় না)
  if (url.pathname.includes('/seg/')) {
    e.respondWith((async () => {
      const cache = await caches.open(SEGC), hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    })());
    return;
  }
  // assets/ ফাইলের নামে হ্যাশ থাকে (কখনো বদলায় না): জমা থাকলে সেটাই, না থাকলে নামিয়ে জমা রাখা
  if (url.pathname.includes('/assets/')) {
    e.respondWith((async () => {
      const cache = await caches.open(ASSETS), hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) { await cache.put(req, res.clone()); trim(cache); }
      return res;
    })());
    return;
  }

  // আলাদা পাতা (গোপনীয়তা নীতি ইত্যাদি): আগে সার্ভার থেকে নতুনটা, নেট না থাকলে ফোনে রাখা কপি
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(SHELL);
      try { const res = await timeout(6000, fetch(req)); if (res.ok) cache.put(req, res.clone()); return res; }
      catch { return (await cache.match(req)) || (await cache.match('./offline.html')) || Response.error(); }
    })());
    return;
  }
  // বাকি (আইকন ইত্যাদি): জমা থাকা কপি সঙ্গে সঙ্গে, পেছনে নতুনটা নামিয়ে রাখা
  e.respondWith((async () => {
    const cache = await caches.open(SHELL), hit = await cache.match(req);
    const net = fetch(req).then(res => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  })());
});
