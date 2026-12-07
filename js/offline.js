/* Powerless - offline.js: keeps a copy of the app on the device, so it still opens when the power and the network are down. */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => { /* the app still works online */ }); });
}
