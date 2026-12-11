// ==UserScript==
// @name         X/Twitter Clean Copy Link (custom embedder)
// @namespace    https://github.com/userscripts/twitter-clean-copy-link
// @version      1.0.1
// @description  Overrides "Copy link" on X/Twitter: strips tracking params and rewrites the URL to a configurable embed-friendly domain (fxtwitter, vxtwitter, or your own).
// @match        https://x.com/*
// @match        https://twitter.com/*
// @match        https://mobile.twitter.com/*
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/edbla/userScripts/main/twitter-clean-copy-link.user.js
// @downloadURL  https://raw.githubusercontent.com/edbla/userScripts/main/twitter-clean-copy-link.user.js
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// @grant        GM_setClipboard
// ==/UserScript==

(() => {
  'use strict';

  /* ---------- Settings ---------- */

  // Embedders are bare hosts; the link becomes https://<host>/<user>/status/<id>
  const PRESETS = {
    fxtwitter: 'fxtwitter.com',
    fixupx: 'fixupx.com',
    vxtwitter: 'vxtwitter.com',
    fixvx: 'fixvx.com',
    twittpr: 'twittpr.com',
    'x.com (clean, no embedder)': 'x.com',
  };

  const KEY_SELECTED = 'selected';
  const KEY_CUSTOM = 'custom'; // { name: template }
  const getCustom = () => GM_getValue(KEY_CUSTOM, {});
  const getAll = () => ({ ...PRESETS, ...getCustom() });
  const getSelected = () => {
    const s = GM_getValue(KEY_SELECTED, 'fxtwitter');
    return getAll()[s] ? s : 'fxtwitter';
  };

  const cleanHost = (h) => h.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const buildUrl = (host, user, id) => `https://${host}/${user}/status/${id}`;

  GM_registerMenuCommand('Choose embedder…', () => {
    const all = getAll();
    const names = Object.keys(all);
    const cur = getSelected();
    const list = names.map((n, i) => `${i + 1}. ${n}${n === cur ? '  (current)' : ''}`).join('\n');
    const ans = prompt(`Pick an embedder by number or name:\n\n${list}`);
    if (!ans) return;
    const pick = names[parseInt(ans, 10) - 1] || names.find((n) => n.toLowerCase() === ans.trim().toLowerCase());
    if (!pick) return alert('No match.');
    GM_setValue(KEY_SELECTED, pick);
    toast(`Embedder: ${pick}`);
  });

  GM_registerMenuCommand('Add custom embedder…', () => {
    const raw = prompt('Embedder host (e.g. fxtwitter.com):');
    const host = raw && cleanHost(raw);
    if (!host) return;
    const custom = getCustom();
    custom[host] = host;
    GM_setValue(KEY_CUSTOM, custom);
    GM_setValue(KEY_SELECTED, host);
    toast(`Added and selected: ${host}`);
  });

  GM_registerMenuCommand('Remove custom embedder…', () => {
    const custom = getCustom();
    const names = Object.keys(custom);
    if (!names.length) return alert('No custom embedders.');
    const ans = prompt(`Remove which?\n\n${names.map((n, i) => `${i + 1}. ${n}`).join('\n')}`);
    const pick = names[parseInt(ans, 10) - 1] || names.find((n) => n === (ans || '').trim());
    if (!pick) return;
    delete custom[pick];
    GM_setValue(KEY_CUSTOM, custom);
    toast(`Removed: ${pick}`);
  });

  /* ---------- Tweet lookup ---------- */

  const STATUS_RE = /^\/([^/]+)\/status\/(\d+)/;
  let lastArticle = null;
  let lastShareAt = 0;

  function parseStatus(href) {
    try {
      const m = new URL(href, location.origin).pathname.match(STATUS_RE);
      return m ? { user: m[1], id: m[2] } : null;
    } catch {
      return null;
    }
  }

  function tweetFromArticle(article) {
    if (!article) return null;
    // The timestamp link belongs to the tweet itself (not a quoted tweet).
    for (const t of article.querySelectorAll('a[href*="/status/"] time')) {
      const r = parseStatus(t.closest('a').getAttribute('href'));
      if (r) return r;
    }
    for (const a of article.querySelectorAll('a[href*="/status/"]')) {
      const r = parseStatus(a.getAttribute('href'));
      if (r) return r;
    }
    return null;
  }

  function currentTweet() {
    return tweetFromArticle(lastArticle) || parseStatus(location.pathname);
  }

  /* ---------- Interception ---------- */

  // Remember which tweet's share button was pressed.
  document.addEventListener(
    'click',
    (e) => {
      const share = e.target.closest?.('[data-testid="share"], button[aria-label="Share post"]');
      if (share) {
        lastArticle = share.closest('article');
        lastShareAt = Date.now();
      }
    },
    true
  );

  const COPY_LINK_RE = /copy (link|post link|link to (post|tweet))/i;

  function isCopyLinkItem(el) {
    const item = el.closest?.('[role="menuitem"]');
    if (!item || !item.closest('[data-testid="Dropdown"]')) return null;
    return COPY_LINK_RE.test(item.textContent || '') ? item : null;
  }

  function intercept(e) {
    if (Date.now() - lastShareAt > 60000) return; // menu not opened via a Share button
    const item = isCopyLinkItem(e.target);
    if (!item) return;
    const tweet = currentTweet();
    if (!tweet) return; // let X handle it
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type !== 'click') return; // swallow pointer events, act on click
    const url = buildUrl(getAll()[getSelected()], tweet.user, tweet.id);
    copy(url);
    closeMenu();
    toast(`Copied (${getSelected()})`);
  }

  for (const type of ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup']) {
    window.addEventListener(type, intercept, true);
  }

  function copy(text) {
    if (typeof GM_setClipboard === 'function') GM_setClipboard(text, 'text');
    else navigator.clipboard.writeText(text);
  }

  function closeMenu() {
    const opts = { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true };
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', opts));
    document.dispatchEvent(new KeyboardEvent('keydown', opts));
  }

  /* ---------- Toast ---------- */

  function toast(msg) {
    const el = document.createElement('div');
    el.textContent = msg;
    Object.assign(el.style, {
      position: 'fixed',
      bottom: '80px',
      left: '50%',
      transform: 'translateX(-50%)',
      background: '#1d9bf0',
      color: '#fff',
      padding: '10px 16px',
      borderRadius: '8px',
      font: '14px system-ui, sans-serif',
      zIndex: 2147483647,
      pointerEvents: 'none',
    });
    (document.body || document.documentElement).appendChild(el);
    setTimeout(() => el.remove(), 2000);
  }
})();
