// Google Analytics (GA4). Fica fora do admin e do preview local, pra não sujar os números.
(function () {
  const id = window.CONFIG && window.CONFIG.GA_ID;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { dataLayer.push(arguments); };
  if (!id || /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) return;
  const s = document.createElement("script");
  s.async = true;
  s.src = "https://www.googletagmanager.com/gtag/js?id=" + id;
  document.head.appendChild(s);
  gtag("js", new Date());
  gtag("config", id);
})();
