/* GoodDiner: Vercel Web Analytics, public production only. */
(function () {
  'use strict';
  var hosts = new Set(['gooddiner.it', 'www.gooddiner.it']);
  var paths = new Set(['/', '/index.html', '/scopri.html', '/business.html']);
  var allowedKeys = new Set(['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id','fbclid','ttclid','gclid','igshid']);
  var sources = new Set(['instagram','tiktok','facebook','google','bing','newsletter','direct']);
  var media = new Set(['social','organic','paid','cpc','email','referral','paid_social']);
  function clean(value) {
    var url;
    try { url = new URL(value, window.location.origin); } catch (_) { return null; }
    if (url.protocol !== 'https:' || !hosts.has(url.hostname) || !paths.has(url.pathname) || url.hash) return null;
    for (var key of url.searchParams.keys()) if (!allowedKeys.has(key)) return null;
    var source = (url.searchParams.get('utm_source') || '').toLowerCase();
    var medium = (url.searchParams.get('utm_medium') || '').toLowerCase();
    url.search = '';
    if (sources.has(source)) url.searchParams.set('utm_source', source);
    if (media.has(medium)) url.searchParams.set('utm_medium', medium);
    return url.toString();
  }
  if (!clean(window.location.href) || navigator.globalPrivacyControl === true || navigator.doNotTrack === '1') return;
  if (document.referrer) {
    try {
      var ref = new URL(document.referrer);
      if (hosts.has(ref.hostname) && !clean(ref.href)) return;
    } catch (_) { return; }
  }
  if (document.querySelector('script[data-gd-vercel-analytics]')) return;
  window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  window.va('beforeSend', function (event) {
    if (!event || event.type !== 'pageview') return null;
    var url = clean(event.url);
    return url ? Object.assign({}, event, { url: url }) : null;
  });
  var script = document.createElement('script');
  script.src = '/_vercel/insights/script.js';
  script.async = true;
  script.referrerPolicy = 'origin';
  script.setAttribute('data-gd-vercel-analytics', '');
  document.head.appendChild(script);
})();
