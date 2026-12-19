// ==UserScript==
// @name         X/Twitter Clean Copy Link (custom embedder)
// @namespace    https://github.com/userscripts/twitter-clean-copy-link
// @version      1.2.0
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
    // Some layouts have no <time>: prefer the link to the tweet this page is about.
    const links = [...article.querySelectorAll('a[href*="/status/"]')]
      .map((a) => parseStatus(a.getAttribute('href')))
      .filter(Boolean);
    const here = parseStatus(location.pathname);
    return links.find((r) => r.id === here?.id) || links[0] || null;
  }

  function currentTweet() {
    return tweetFromArticle(lastArticle) || parseStatus(location.pathname);
  }

  /* ---------- Interception ---------- */

  // X ships two UIs: the older one (timeline) and a newer one (seen on tweet pages).
  const SHARE_BUTTON = '[data-testid="share"], [data-engagement-action="share"], button[aria-label="Share post"]';
  const SHARE_MENU = '[data-testid="Dropdown"], [data-share-menu]';

  // Remember which tweet's share button was pressed. The newer menu opens on
  // pointerdown, so listen for that as well as click (keyboard activation).
  for (const type of ['pointerdown', 'click']) {
    window.addEventListener(
      type,
      (e) => {
        const share = e.target.closest?.(SHARE_BUTTON);
        if (share) {
          lastArticle = share.closest('article');
          lastShareAt = Date.now();
        }
      },
      true
    );
  }

  const COPY_LINK_RE = /copy (link|post link|link to (post|tweet))/i;

  function isCopyLinkItem(el) {
    const item = el.closest?.('[role="menuitem"]');
    if (!item || item.closest('[data-ce]') || !item.closest(SHARE_MENU)) return null;
    if (item.dataset.ceCopy) return item;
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

  /* ---------- On-page picker (inside X's share menu) ---------- */

  const css = document.createElement('style');
  css.textContent = `
    [data-ce]{cursor:pointer}
    [data-ce]:hover{background-color:color-mix(in srgb,currentColor 10%,transparent)}
    [data-ce-input]{background:transparent;border:0;border-bottom:1px solid color-mix(in srgb,currentColor 40%,transparent);
      color:inherit;font:inherit;outline:none;width:100%;padding:2px 0}
    [data-ce-x]{margin-left:auto;padding:0 8px;opacity:.55}
    [data-ce-x]:hover{opacity:1;color:rgb(244,33,46)}
    [data-ce-sub]{padding-left:12px}
  `;
  document.documentElement.appendChild(css);

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const ICONS = {
    swap: 'M4.5 3.88l4.43 4.12-1.36 1.46L5.5 7.55V16c0 1.1.9 2 2 2H13v2H7.5c-2.21 0-4-1.79-4-4V7.55L1.43 9.46 0 8l4.5-4.12zM19.5 16.45V8c0-1.1-.9-2-2-2H12V4h5.5c2.21 0 4 1.79 4 4v8.45l2.07-1.91L25 16l-4.5 4.12L16 16l1.43-1.46 2.07 1.91z',
    cog: 'M10.54 1.75h2.92l1.57 2.36c.11.17.32.25.53.21l2.53-.59 2.17 2.17-.59 2.53c-.05.21.04.42.21.53l2.36 1.57v2.92l-2.36 1.57c-.17.11-.26.32-.21.53l.59 2.53-2.17 2.17-2.53-.59c-.21-.05-.42.04-.53.21l-1.57 2.36h-2.92l-1.58-2.36c-.11-.17-.32-.26-.53-.21l-2.53.59-2.17-2.17.59-2.53c.05-.21-.04-.42-.21-.53l-2.35-1.57v-2.92L4.1 8.97c.17-.11.26-.32.21-.53L3.52 5.91l2.17-2.17 2.53.59c.21.05.42-.04.53-.21l1.58-2.37zM12 15c1.66 0 3-1.34 3-3s-1.34-3-3-3-3 1.34-3 3 1.34 3 3 3z',
    check: 'M9.64 18.952l-5.55-4.861 1.317-1.504 3.951 3.459 8.459-10.948L19.4 6.32 9.64 18.952z',
    plus: 'M11 11V4h2v7h7v2h-7v7h-2v-7H4v-2h7z',
  };

  function setIcon(item, name) {
    const svg = item.querySelector('svg');
    if (!svg) return;
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.replaceChildren();
    const g = document.createElementNS(SVG_NS, 'g');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', ICONS[name]);
    path.setAttribute('fill-rule', 'evenodd');
    g.appendChild(path);
    svg.appendChild(g);
  }

  function setLabel(item, text) {
    // Deepest element that holds the visible text.
    let el = item;
    const leaves = [...item.querySelectorAll('span, div')].filter((n) => !n.children.length && n.textContent.trim());
    el = leaves[leaves.length - 1] || item;
    el.textContent = text;
    return el;
  }

  // Clone X's own "Copy link" row so spacing, fonts and colours match the theme.
  function makeRow(template, label, icon, onClick) {
    const row = template.cloneNode(true);
    row.removeAttribute('data-ce-copy');
    row.dataset.ce = '1';
    row.removeAttribute('id');
    setLabel(row, label);
    setIcon(row, icon);
    const stop = (e) => {
      e.preventDefault();
      e.stopPropagation();
    };
    row.addEventListener('mousedown', stop);
    row.addEventListener('pointerdown', stop);
    row.addEventListener('click', (e) => {
      stop(e);
      onClick(e);
    });
    return row;
  }

  function enhance(dropdown) {
    if (dropdown.querySelector('[data-ce-root]')) return;
    if (Date.now() - lastShareAt > 60000) return;
    const items = [...dropdown.querySelectorAll('[role="menuitem"]')];
    const copy =
      items.find((i) => COPY_LINK_RE.test(i.textContent || '')) ||
      (Date.now() - lastShareAt < 5000 ? items[0] : null); // first row of the share menu
    if (!copy) return;
    copy.dataset.ceCopy = '1';

    const root = document.createElement('div');
    root.dataset.ceRoot = '1';
    let open = false;

    const render = () => {
      root.replaceChildren();
      const all = getAll();
      const cur = getSelected();
      const head = makeRow(copy, 'Embedder settings', 'cog', () => {
        open = !open;
        render();
      });
      head.dataset.ce = '1';
      root.appendChild(head);
      if (!open) return;

      const custom = getCustom();
      for (const name of Object.keys(all)) {
        const row = makeRow(copy, all[name], name === cur ? 'check' : 'swap', () => {
          GM_setValue(KEY_SELECTED, name);
          open = false;
          render();
        });
        row.dataset.ceSub = '1';
        if (name !== cur) row.querySelector('svg')?.style.setProperty('visibility', 'hidden');
        if (name in custom) {
          const x = document.createElement('span');
          x.dataset.ceX = '1';
          x.textContent = '×';
          x.title = 'Remove';
          x.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const c = getCustom();
            delete c[name];
            GM_setValue(KEY_CUSTOM, c);
            render();
          });
          row.appendChild(x);
        }
        root.appendChild(row);
      }

      const add = makeRow(copy, 'Add custom host…', 'plus', () => {
        const label = setLabel(add, '');
        const input = document.createElement('input');
        input.dataset.ceInput = '1';
        input.placeholder = 'fxtwitter.com';
        input.spellcheck = false;
        label.appendChild(input);
        for (const t of ['click', 'mousedown', 'keyup', 'keypress']) input.addEventListener(t, (e) => e.stopPropagation());
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Escape') return; // let X close the menu
          e.stopPropagation();
          if (e.key !== 'Enter') return;
          const host = cleanHost(input.value);
          if (!host) return;
          const c = getCustom();
          c[host] = host;
          GM_setValue(KEY_CUSTOM, c);
          GM_setValue(KEY_SELECTED, host);
          open = false;
          render();
        });
        input.focus();
      });
      add.dataset.ceSub = '1';
      root.appendChild(add);
    };

    render();
    items[items.length - 1].after(root); // bottom of the menu
  }

  new MutationObserver(() => {
    for (const d of document.querySelectorAll(SHARE_MENU)) enhance(d);
  }).observe(document.documentElement, { childList: true, subtree: true });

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
