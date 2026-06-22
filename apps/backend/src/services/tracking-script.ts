export function getTrackingScriptCode(hostUrl: string): string {
  const base = hostUrl.replace(/\/+$/, '');
  return `(function() {
  var urlParams = new URLSearchParams(window.location.search);
  var script = document.currentScript;
  var workspaceSlug = script ? new URL(script.src).searchParams.get('w') : null;
  if (!workspaceSlug) {
    workspaceSlug = urlParams.get('t1o1_workspace_slug');
  }
  if (!workspaceSlug) return;

  var BASE = "${base}";

  // --- Privacy gates (client side) -----------------------------------------
  // Honor Do Not Track + Global Privacy Control. When set, we neither store a
  // cookie nor send events. The server enforces the same rules as a backstop.
  function dntEnabled() {
    var dnt = navigator.doNotTrack || window.doNotTrack || navigator.msDoNotTrack;
    return dnt === '1' || dnt === 'yes' || dnt === true;
  }
  function gpcEnabled() {
    return navigator.globalPrivacyControl === true;
  }
  // Consent: if a banner has set t1o1_consent=denied, do not track. Absence of
  // the flag is treated as allowed for non-EU; the banner manages EU opt-in.
  function consentDenied() {
    try { return localStorage.getItem('t1o1_consent') === 'denied'; } catch (e) { return false; }
  }
  var TRACKING_BLOCKED = dntEnabled() || gpcEnabled() || consentDenied();

  // Resolve visitor ID (cookie + localStorage fallback for in-app browsers)
  function readCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : null;
  }
  var vid = urlParams.get('t1o1_visitor_id') || readCookie('t1o1_vid') || localStorage.getItem('t1o1_vid');
  if (!vid && !TRACKING_BLOCKED) {
    vid = 'v_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
  }
  if (vid && !TRACKING_BLOCKED) {
    try { localStorage.setItem('t1o1_vid', vid); } catch (e) {}
    // 90-day first-party cookie per the compliance guide.
    document.cookie = "t1o1_vid=" + vid + "; path=/; max-age=7776000; SameSite=Lax" + (location.protocol === 'https:' ? "; Secure" : "");
  }

  // Resolve Smart Link ID
  var smartLinkId = urlParams.get('t1o1_smart_link_id') || localStorage.getItem('t1o1_smart_link_id');
  if (urlParams.get('t1o1_smart_link_id')) {
    try { localStorage.setItem('t1o1_smart_link_id', urlParams.get('t1o1_smart_link_id')); } catch (e) {}
  }

  // Resolve Content ID
  var contentId = urlParams.get('t1o1_content_id') || localStorage.getItem('t1o1_content_id');
  if (urlParams.get('t1o1_content_id')) {
    try { localStorage.setItem('t1o1_content_id', urlParams.get('t1o1_content_id')); } catch (e) {}
  }

  // Resolve Session ID
  var sid = sessionStorage.getItem('t1o1_sid');
  if (!sid) {
    sid = 's_' + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
    try { sessionStorage.setItem('t1o1_sid', sid); } catch (e) {}
  }

  var collectUrl = BASE + "/collect";
  var identifyUrl = BASE + "/api/identify";

  // Send event
  function sendEvent(eventType, meta) {
    if (TRACKING_BLOCKED || !vid) return;
    var payload = {
      workspaceSlug: workspaceSlug,
      visitorId: vid,
      sessionId: sid,
      smartLinkId: smartLinkId || null,
      contentId: contentId || null,
      eventType: eventType,
      referrer: document.referrer || null,
      url: window.location.href,
      title: document.title || null,
      metadata: meta || {}
    };

    fetch(collectUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'include',
      mode: 'cors',
      keepalive: true
    }).catch(function(err) {});
  }

  sendEvent('page_view');

  // --- Behavior capture: scroll / watch_time / hover / exit_intent ----------
  // These feed the backend behavior + exit-intent analytics. Each signal is
  // throttled and de-duplicated so a session emits a bounded number of events.
  var curScrollPct = 0;
  var maxVideoPct = 0; // high-water mark of % watched across page media
  var scrollMarks = {};
  var scrollScheduled = false;
  // Engagement depth drives exit-popup targeting: how far the visitor got,
  // whether they read (scroll) or watched (video).
  function engagementPct() { return Math.max(curScrollPct, maxVideoPct); }
  function measureScroll() {
    scrollScheduled = false;
    var doc = document.documentElement;
    var body = document.body || {};
    var scrollTop = window.pageYOffset || doc.scrollTop || 0;
    var full = Math.max(body.scrollHeight || 0, doc.scrollHeight || 0);
    var range = full - window.innerHeight;
    curScrollPct = range > 0 ? Math.min(100, Math.round((scrollTop / range) * 100)) : 100;
    [25, 50, 75, 100].forEach(function(mark) {
      if (curScrollPct >= mark && !scrollMarks[mark]) {
        scrollMarks[mark] = true;
        sendEvent('scroll', { depth: mark });
      }
    });
  }
  window.addEventListener('scroll', function() {
    if (scrollScheduled) return;
    scrollScheduled = true;
    (window.requestAnimationFrame || function(cb) { setTimeout(cb, 120); })(measureScroll);
  }, { passive: true });

  // Watch-time + VSL drop-off on HTML5 <video>/<audio>: accumulate played
  // seconds (high-water mark) and emit video_play/video_pause carrying the
  // current playback position so the backend can build the VSL drop-off map.
  // videoId resolves from a data-t1o1-video attribute, else the page content id.
  var mediaTrackers = [];
  function mediaVideoId(el) {
    return el.getAttribute('data-t1o1-video') ||
           (el.closest && el.closest('[data-t1o1-video]') ? el.closest('[data-t1o1-video]').getAttribute('data-t1o1-video') : null) ||
           contentId || null;
  }
  function trackMedia(el) {
    if (el.__t1o1_media) return;
    el.__t1o1_media = true;
    var watched = 0, lastTs = 0, reported = 0;
    var videoId = mediaVideoId(el);
    function tick() {
      if (el.paused || el.ended) return;
      var now = Date.now();
      if (lastTs) watched += (now - lastTs) / 1000;
      lastTs = now;
    }
    function flush(reason) {
      tick();
      var secs = Math.round(watched);
      if (secs <= reported) return;
      reported = secs;
      var dur = (el.duration && isFinite(el.duration)) ? el.duration : null;
      var pct = dur ? Math.min(100, Math.round((el.currentTime / dur) * 100)) : null;
      if (pct != null && pct > maxVideoPct) maxVideoPct = pct;
      sendEvent('watch_time', {
        seconds: secs,
        duration: dur,
        percent: pct,
        src: el.currentSrc || el.src || null,
        videoId: videoId,
        reason: reason || 'tick'
      });
    }
    function position(eventType) {
      sendEvent(eventType, {
        timestampSec: Math.round(el.currentTime || 0),
        duration: (el.duration && isFinite(el.duration)) ? el.duration : null,
        videoId: videoId
      });
    }
    el.addEventListener('play', function() { lastTs = Date.now(); position('video_play'); });
    el.addEventListener('timeupdate', tick);
    el.addEventListener('pause', function() { flush('pause'); position('video_pause'); lastTs = 0; });
    el.addEventListener('ended', function() { flush('ended'); position('video_pause'); lastTs = 0; });
    setInterval(function() { if (!el.paused && !el.ended) flush('interval'); }, 15000);
    mediaTrackers.push(flush);
  }
  function watchMedia() {
    document.querySelectorAll('video, audio').forEach(trackMedia);
  }
  watchMedia();

  // Hover intent: a dwell of >=600ms on a CTA-ish element, once per element,
  // capped per session to avoid flooding.
  var hoverCount = 0;
  document.addEventListener('mouseover', function(e) {
    if (hoverCount >= 40) return;
    var t = e.target;
    if (!t || !t.closest) return;
    var el = t.closest('a, button, [role="button"], [data-t1o1-track]');
    if (!el || el.__t1o1_hover) return;
    var timer = setTimeout(function() {
      if (el.__t1o1_hover) return;
      el.__t1o1_hover = true;
      hoverCount++;
      var label = (el.getAttribute('aria-label') || el.textContent || '').replace(/\\s+/g, ' ').trim().substring(0, 80);
      sendEvent('hover', { tag: el.tagName.toLowerCase(), label: label, href: el.getAttribute('href') || null });
    }, 600);
    el.addEventListener('mouseleave', function() { clearTimeout(timer); }, { once: true });
  }, { passive: true });

  // CTA/link clicks: this is the "clicked what" feed for YouTube/Instagram
  // smart links after the visitor lands on a creator's page.
  document.addEventListener('click', function(e) {
    var t = e.target;
    if (!t || !t.closest) return;
    var el = t.closest('a, button, [role="button"], [data-t1o1-track]');
    if (!el) return;
    var label = (el.getAttribute('aria-label') || el.getAttribute('data-t1o1-label') || el.textContent || '').replace(/\s+/g, ' ').trim().substring(0, 120);
    var href = el.getAttribute('href') || el.getAttribute('data-t1o1-href') || null;
    sendEvent('click', {
      label: label || el.tagName.toLowerCase(),
      href: href,
      tag: el.tagName.toLowerCase()
    });
  }, { capture: true });

  // --- Smart exit popups ----------------------------------------------------
  // Behavior-targeted popups: when the visitor is about to leave, show the
  // highest-priority active popup whose watch/scroll window matches how far
  // they got (e.g. watched 80% but didn't buy -> payment plan; bounced early
  // -> lead magnet). Config is fetched once per page from the workspace.
  var exitPopups = [];
  var popupShown = false;
  if (!TRACKING_BLOCKED) {
    fetch(BASE + '/api/track/exit-popups/' + encodeURIComponent(workspaceSlug), {
      method: 'GET', mode: 'cors', credentials: 'omit'
    })
      .then(function(r) { return r.ok ? r.json() : null; })
      .then(function(j) { if (j && j.popups) exitPopups = j.popups; })
      .catch(function(e) {});
  }

  function pickPopup() {
    var depth = engagementPct();
    // exitPopups arrives sorted by priority asc; first match wins.
    for (var i = 0; i < exitPopups.length; i++) {
      var p = exitPopups[i];
      var lo = typeof p.minWatchPct === 'number' ? p.minWatchPct : 0;
      var hi = typeof p.maxWatchPct === 'number' ? p.maxWatchPct : 100;
      if (depth >= lo && depth <= hi) return p;
    }
    return null;
  }

  function showPopup(p) {
    if (popupShown) return;
    popupShown = true;
    sendEvent('exit_popup_shown', { popupId: p.id, depth: engagementPct() });

    var overlay = document.createElement('div');
    overlay.setAttribute('data-t1o1-popup', '1');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:flex;' +
      'align-items:center;justify-content:center;background:rgba(15,12,30,.55);' +
      'font-family:-apple-system,Segoe UI,Roboto,sans-serif';

    var card = document.createElement('div');
    card.style.cssText = 'position:relative;max-width:420px;width:90%;background:#fff;' +
      'border-radius:16px;padding:32px 28px;box-shadow:0 24px 60px rgba(0,0,0,.3);text-align:center';

    function esc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    card.innerHTML =
      '<button data-t1o1-close style="position:absolute;top:12px;right:14px;border:0;' +
        'background:transparent;font-size:22px;line-height:1;color:#888;cursor:pointer">&times;</button>' +
      '<h2 style="margin:0 0 10px;font-size:22px;color:#1a1a1a">' + esc(p.headline) + '</h2>' +
      '<p style="margin:0 0 22px;font-size:15px;color:#555;line-height:1.5">' + esc(p.body) + '</p>' +
      '<a data-t1o1-cta href="' + esc(p.ctaUrl) + '" style="display:inline-block;padding:13px 26px;' +
        'background:#6d28d9;color:#fff;border-radius:9px;text-decoration:none;font-weight:600">' +
        esc(p.ctaText) + '</a>';

    function close() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') { sendEvent('exit_popup_dismissed', { popupId: p.id }); close(); } }

    overlay.appendChild(card);
    overlay.addEventListener('click', function(e) {
      if (e.target === overlay) { sendEvent('exit_popup_dismissed', { popupId: p.id }); close(); }
    });
    card.querySelector('[data-t1o1-close]').addEventListener('click', function() {
      sendEvent('exit_popup_dismissed', { popupId: p.id }); close();
    });
    card.querySelector('[data-t1o1-cta]').addEventListener('click', function() {
      sendEvent('exit_popup_clicked', { popupId: p.id, href: p.ctaUrl });
    });
    document.addEventListener('keydown', onKey);
    document.body.appendChild(overlay);
  }

  // Exit intent (desktop): cursor leaves the viewport past the top edge.
  var exitFired = false;
  document.addEventListener('mouseout', function(e) {
    if (exitFired) return;
    if (e.relatedTarget == null && e.clientY <= 0) {
      exitFired = true;
      sendEvent('exit_intent', { type: 'mouse_leave_top', scrollDepth: curScrollPct });
      var p = pickPopup();
      if (p) showPopup(p);
    }
  });

  // Flush pending watch-time when the page is backgrounded or unloaded so we
  // don't lose the final segment (covers mobile, where there is no mouseout).
  function flushAll(reason) {
    mediaTrackers.forEach(function(flush) { flush(reason || 'hidden'); });
  }
  document.addEventListener('visibilitychange', function() {
    if (document.visibilityState === 'hidden') flushAll('hidden');
  });
  window.addEventListener('pagehide', function() { flushAll('pagehide'); });

  // Public API
  window.t1o1 = function(action, eventType, data) {
    if (action === 'track') {
      sendEvent(eventType, data);
    } else if (action === 'identify' && eventType) {
      // t1o1('identify', 'user@example.com') or t1o1('identify', '+15551234567')
      if (EMAIL_RE.test(String(eventType).trim().toLowerCase())) identify(eventType, null);
      else identify(null, eventType);
    } else if (action === 'consent') {
      // t1o1('consent', 'granted' | 'denied')
      try { localStorage.setItem('t1o1_consent', eventType); } catch (e) {}
      if (eventType === 'denied') TRACKING_BLOCKED = true;
    }
  };

  // --- Piece 2: identity capture -------------------------------------------
  // Silently links an email or phone typed on the page to the visitor id so a
  // later webhook attributes back to this click.
  var EMAIL_RE = /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/;
  var PHONE_RE = /^\\+?[\\d\\s().-]{7,32}$/;
  var identifiedEmails = {};
  var identifiedPhones = {};
  function normalizePhone(phone) {
    phone = String(phone || '').trim();
    if (!PHONE_RE.test(phone)) return null;
    var hasPlus = phone.charAt(0) === '+';
    var digits = phone.replace(/\\D/g, '');
    var normalized = null;
    if (hasPlus) normalized = '+' + digits;
    else if (digits.length === 10) normalized = '+1' + digits;
    else if (digits.length === 11 && digits.charAt(0) === '1') normalized = '+' + digits;
    return /^\\+[1-9]\\d{7,14}$/.test(normalized || '') ? normalized : null;
  }
  function identify(email, phone) {
    if (TRACKING_BLOCKED || !vid || (!email && !phone)) return;
    var payload = { workspaceSlug: workspaceSlug, visitorId: vid };
    email = email ? String(email).trim().toLowerCase() : '';
    if (email) {
      if (!EMAIL_RE.test(email) || identifiedEmails[email]) email = '';
      else {
        identifiedEmails[email] = true;
        payload.email = email;
      }
    }
    phone = normalizePhone(phone);
    if (phone) {
      if (identifiedPhones[phone]) phone = null;
      else {
        identifiedPhones[phone] = true;
        payload.phone = phone;
      }
    }
    if (!payload.email && !payload.phone) return;
    fetch(identifyUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'include',
      mode: 'cors'
    }).catch(function(err) {});
  }

  function watchIdentityInputs() {
    var inputs = document.querySelectorAll('input[type="email"], input[type="tel"], input[name*="email" i], input[id*="email" i], input[name*="phone" i], input[id*="phone" i], input[name*="mobile" i], input[id*="mobile" i]');
    inputs.forEach(function(input) {
      if (input.__t1o1_watched) return;
      input.__t1o1_watched = true;
      var handler = function() {
        if (!input.value) return;
        var name = ((input.getAttribute('name') || '') + ' ' + (input.getAttribute('id') || '') + ' ' + (input.getAttribute('type') || '')).toLowerCase();
        if (name.indexOf('phone') > -1 || name.indexOf('mobile') > -1 || name.indexOf('tel') > -1) identify(null, input.value);
        else identify(input.value, null);
      };
      input.addEventListener('change', handler);
      input.addEventListener('blur', handler);
    });
    // Capture on form submit too (covers paste-then-submit without blur).
    document.querySelectorAll('form').forEach(function(form) {
      if (form.__t1o1_submit_watched) return;
      form.__t1o1_submit_watched = true;
      form.addEventListener('submit', function() {
        form.querySelectorAll('input').forEach(function(i) {
          if (!i.value) return;
          var value = String(i.value).trim();
          if (EMAIL_RE.test(value.toLowerCase())) identify(value, null);
          else if (normalizePhone(value)) identify(null, value);
        });
      });
    });
  }

  function attributionParams() {
    var params = {};
    if (smartLinkId) {
      params.t1o1_smart_link_id = smartLinkId;
      // Stripe and some checkout builders use this as their native attribution
      // passthrough, so keep it in sync with the SmartLink id.
      params.client_reference_id = smartLinkId;
    }
    if (vid) params.t1o1_visitor_id = vid;
    if (contentId) params.t1o1_content_id = contentId;
    params.t1o1_workspace_slug = workspaceSlug;
    return params;
  }

  var URL_STAMP_RULES = [
    // Forms: hidden fields are populated from query params when the form defines
    // matching hidden fields.
    { name: 'typeform', test: function(host) { return host.indexOf('typeform.com') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id', 't1o1_workspace_slug'] },
    { name: 'tally', test: function(host) { return host.indexOf('tally.so') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id', 't1o1_workspace_slug'] },
    // Booking tools. Calendly commonly preserves utm_* through webhooks, so add
    // both Track1on1 fields and a utm_term fallback.
    { name: 'calendly', test: function(host) { return host.indexOf('calendly.com') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id', 'utm_term'] },
    { name: 'calcom', test: function(host) { return host === 'cal.com' || host.indexOf('.cal.com') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    { name: 'hubspot-meetings', test: function(host) { return /^meetings(-[a-z0-9]+)?\\.hubspot\\.com$/.test(host); }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    // Funnel/course/CRM embeds and checkout links.
    { name: 'stripe', test: function(host) { return host.indexOf('stripe.com') > -1; }, params: ['client_reference_id', 't1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    { name: 'whop', test: function(host) { return host.indexOf('whop.com') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    { name: 'gohighlevel', test: function(host) { return host.indexOf('leadconnectorhq.com') > -1 || host.indexOf('gohighlevel.com') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    { name: 'kit', test: function(host) { return host.indexOf('kit.com') > -1 || host.indexOf('convertkit.com') > -1 || host.indexOf('ck.page') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    { name: 'kajabi', test: function(host) { return host.indexOf('kajabi.com') > -1 || host.indexOf('mykajabi.com') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    { name: 'teachable', test: function(host) { return host.indexOf('teachable.com') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    { name: 'clickfunnels', test: function(host) { return host.indexOf('clickfunnels.com') > -1 || host.indexOf('myclickfunnels.com') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    { name: 'close', test: function(host) { return host.indexOf('close.com') > -1 || host.indexOf('close.io') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] },
    { name: 'salesforce', test: function(host) { return host.indexOf('force.com') > -1 || host.indexOf('salesforce.com') > -1; }, params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] }
  ];

  function matchingUrlRule(urlVal) {
    try {
      var u = new URL(urlVal, window.location.href);
      var host = u.hostname.replace(/^www\\./, '').toLowerCase();
      for (var i = 0; i < URL_STAMP_RULES.length; i++) {
        if (URL_STAMP_RULES[i].test(host, u)) return { rule: URL_STAMP_RULES[i], url: u };
      }
      if (urlVal.indexOf('checkout') > -1 || urlVal.indexOf('booking') > -1 || urlVal.indexOf('calendar') > -1) {
        return { rule: { name: 'generic', params: ['t1o1_smart_link_id', 't1o1_visitor_id', 't1o1_content_id'] }, url: u };
      }
    } catch (e) {}
    return null;
  }

  function stampUrl(urlVal) {
    var match = matchingUrlRule(urlVal);
    if (!match) return urlVal;
    var params = attributionParams();
    match.rule.params.forEach(function(name) {
      var value = name === 'utm_term' ? smartLinkId : params[name];
      if (value && !match.url.searchParams.has(name)) {
        match.url.searchParams.set(name, value);
      }
    });
    return match.url.toString();
  }

  function stampPage() {
    if (TRACKING_BLOCKED) return;
    // 1. Stamp Forms
    var forms = document.querySelectorAll('form');
    forms.forEach(function(form) {
      var params = attributionParams();
      Object.keys(params).forEach(function(name) {
        injectHiddenField(form, name, params[name]);
      });
    });

    // 2. Stamp Links & Iframes (Typeform/Tally/Calendly/Cal/Stripe/GHL/etc.)
    var links = document.querySelectorAll('a[href], iframe[src], script[src]');
    links.forEach(function(el) {
      var hrefAttr = el.tagName === 'A' ? 'href' : 'src';
      var urlVal = el.getAttribute(hrefAttr);
      if (!urlVal) return;
      var next = stampUrl(urlVal);
      if (next !== urlVal) el.setAttribute(hrefAttr, next);
    });

    // 3. Common embed attributes used by Calendly, Typeform, Tally, and GHL.
    document.querySelectorAll('[data-url], [data-src]').forEach(function(el) {
      ['data-url', 'data-src'].forEach(function(attr) {
        var val = el.getAttribute(attr);
        if (!val) return;
        var next = stampUrl(val);
        if (next !== val) el.setAttribute(attr, next);
      });
    });

    // 4. Known hidden-field naming conventions in embedded builders.
    if (vid) {
      setInputValue('input[name="t1o1_visitor_id"], input[data-q="t1o1_visitor_id"], input[data-name="t1o1_visitor_id"]', vid);
    }
    if (smartLinkId) {
      setInputValue('input[name="t1o1_smart_link_id"], input[data-q="t1o1_smart_link_id"], input[data-name="t1o1_smart_link_id"], input[name="fields[t1o1_smart_link_id]"]', smartLinkId);
      setInputValue('input[name="client_reference_id"], input[data-name="client_reference_id"]', smartLinkId);
    }
    if (contentId) {
      setInputValue('input[name="t1o1_content_id"], input[data-q="t1o1_content_id"], input[data-name="t1o1_content_id"]', contentId);
    }

    // 5. srcdoc embeds need string rewriting because their internal links are not
    // reachable as normal DOM nodes from the parent page.
    document.querySelectorAll('iframe[srcdoc]').forEach(function(iframe) {
      var html = iframe.getAttribute('srcdoc');
      if (!html) return;
      var next = html.replace(/(href|src|data-url)=(["'])(https?:\\/\\/[^"']*)\\2/gi, function(match, attr, quote, rawUrl) {
        var stamped = stampUrl(rawUrl);
        return attr + '=' + quote + stamped + quote;
      });
      if (next !== html) iframe.setAttribute('srcdoc', next);
    });

    watchIdentityInputs();
    watchMedia();
  }

  function setInputValue(selector, value) {
    document.querySelectorAll(selector).forEach(function(input) {
      if (!input || input.value === value) return;
      input.value = value;
      try {
        input.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
        input.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
      } catch (e) {}
    });
  }

  // Patch dynamic assignments used by third-party widgets that set href/src
  // after the node is created.
  function patchUrlProperty(tagName, prop) {
    try {
      var proto = tagName === 'a' ? HTMLAnchorElement.prototype :
        tagName === 'iframe' ? HTMLIFrameElement.prototype :
        tagName === 'script' ? HTMLScriptElement.prototype : null;
      if (!proto || proto.__t1o1_patched) return;
      var desc = Object.getOwnPropertyDescriptor(proto, prop);
      if (!desc || !desc.set || !desc.get) return;
      Object.defineProperty(proto, prop, {
        get: function() { return desc.get.call(this); },
        set: function(value) {
          if (typeof value === 'string') {
            value = stampUrl(value);
          }
          return desc.set.call(this, value);
        },
        configurable: true,
        enumerable: desc.enumerable
      });
      proto.__t1o1_patched = true;
    } catch (e) {}
  }
  patchUrlProperty('a', 'href');
  patchUrlProperty('iframe', 'src');
  patchUrlProperty('script', 'src');

  function injectHiddenField(form, name, value) {
    var input = form.querySelector('input[name="' + name + '"]');
    if (!input) {
      input = document.createElement('input');
      input.type = 'hidden';
      input.name = name;
      form.appendChild(input);
    }
    input.value = value;
  }

  // Stamp immediately and on mutations (to handle dynamically loaded forms)
  stampPage();
  if (window.MutationObserver) {
    var observer = new MutationObserver(stampPage);
    observer.observe(document.body, { childList: true, subtree: true });
  } else {
    setInterval(stampPage, 2000);
  }
})();`;
}
