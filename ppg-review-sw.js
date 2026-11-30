// Dedicated notification worker in a non-page scope; no root worker replacement or data caching.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data?.json() || {};
  } catch {}
  const url = new URL(data.url || "/ppg-review.html", self.location.origin);
  const safe =
    url.origin === self.location.origin && url.pathname === "/ppg-review.html";
  event.waitUntil(
    self.registration.showNotification("PPG Digital UBNB", {
      body: "Ada komunikasi privat baru. Buka dengan PIN Anda.",
      icon: "/icon-192.png",
      tag: "ppg-private",
      data: {
        url: safe
          ? url.href
          : new URL("/ppg-review.html", self.location.origin).href,
      },
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(
    event.notification.data?.url || "/ppg-review.html",
    self.location.origin,
  );
  if (
    url.origin !== self.location.origin ||
    url.pathname !== "/ppg-review.html"
  )
    return;
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const client = clients.find(
        (c) => new URL(c.url).pathname === "/ppg-review.html",
      );
      if (client) {
        await client.navigate(url.href);
        await client.focus();
      } else await self.clients.openWindow(url.href);
    })(),
  );
});
