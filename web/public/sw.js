// Shows alerts for new chat messages. It caches nothing, so the app always loads fresh.
self.addEventListener("push", (e) => {
  const { title, url } = e.data.json();
  e.waitUntil(self.registration.showNotification(title, { icon: "/apple-touch-icon.png", tag: url, renotify: true, data: { url } }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window" }).then(async (tabs) => {
      if (!tabs[0]) return self.clients.openWindow(e.notification.data.url);
      await tabs[0].focus();
      return tabs[0].navigate(e.notification.data.url).catch(() => self.clients.openWindow(e.notification.data.url));
    }),
  );
});
