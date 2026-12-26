// Network pehle; internet na ho to saved page dikhta hai. Supabase data cache nahi hota.
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET" || new URL(r.url).origin !== location.origin) return;
  e.respondWith(fetch(r).then((res) => {
    const copy = res.clone();
    if (res.ok) caches.open("cp-v1").then((c) => c.put(r, copy));
    return res;
  }).catch(() => caches.match(r)));
});
