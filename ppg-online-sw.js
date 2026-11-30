// Dedicated notification worker in a non-page scope; no root worker replacement or data caching.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data?.json() || {};
  } catch {}
  const url = new URL(data.url || "/ppg-online/", self.location.origin);
  const safe =
    url.origin === self.location.origin &&
    ["/ppg-online", "/ppg-online/", "/ppg-online.html"].includes(url.pathname);
  event.waitUntil(
    self.registration.showNotification("PPG Digital UBNB", {
      body: "Ada komunikasi privat baru. Buka dengan PIN Anda.",
      icon: "/icon-192.png",
      tag: "ppg-private",
      data: {
        url: safe
          ? url.href
          : new URL("/ppg-online/", self.location.origin).href,
      },
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(
    event.notification.data?.url || "/ppg-online/",
    self.location.origin,
  );
  if (
    url.origin !== self.location.origin ||
    !["/ppg-online", "/ppg-online/", "/ppg-online.html"].includes(url.pathname)
  )
    return;
  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const client = clients.find((c) =>
        ["/ppg-online", "/ppg-online/", "/ppg-online.html"].includes(
          new URL(c.url).pathname,
        ),
      );
      if (client) {
        await client.navigate(url.href);
        await client.focus();
      } else await self.clients.openWindow(url.href);
    })(),
  );
});
