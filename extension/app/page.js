// Runs in the store's tab. The tool draws itself in a hidden element there; this file sends that drawing to the
// sidebar and passes back what the person does in it.
(() => {
  if (globalThis.pdhPage) return;
  globalThis.pdhPage = true;
  const label = el => [el.tagName, ...[...el.attributes].filter(a => a.name.startsWith('data-')).map(a => a.name + '=' + a.value).sort()].join('|');
  // The drawing may have changed since the click: the element must still carry the same label.
  function find(root, { path, label: want }) {
    let el = root;
    for (const i of path) el = el && el.children[i];
    if (el && el !== root && label(el) === want) return el;
    return want.includes('|') ? [...root.querySelectorAll(want.split('|')[0])].find(x => label(x) === want) : null;
  }
  chrome.runtime.onConnect.addListener(port => {
    const host = document.getElementById('fkm-host'), root = host && host.shadowRoot;
    if (!root) { port.disconnect(); return; }
    let timer = 0, last = 0, clicked = 0;
    const send = () => {
      timer = 0; last = Date.now();
      // What was typed or ticked lives outside the markup: write it in first.
      for (const el of root.querySelectorAll('input,textarea,option')) {
        if (el.tagName === 'OPTION') { if (el.defaultSelected !== el.selected) el.defaultSelected = el.selected; }
        else if (/^(checkbox|radio)$/.test(el.type)) { if (el.defaultChecked !== el.checked) el.defaultChecked = el.checked; }
        else if (el.defaultValue !== el.value) el.defaultValue = el.value;
      }
      watch.takeRecords();
      port.postMessage({ html: root.innerHTML });
    };
    const soon = () => { if (!timer) timer = setTimeout(send, Math.max(20, 150 - (Date.now() - last))); };
    const watch = new MutationObserver(soon);
    watch.observe(root, { childList: true, subtree: true, attributes: true, characterData: true });
    // The tool asks the sidebar to open tabs or copy text. Only right after a click, so a store cannot ask by itself.
    const asked = e => {
      if (Date.now() - clicked > 2000) return;
      try { const { type, value } = JSON.parse(e.detail); if (type === 'open' || type === 'copy') port.postMessage({ [type]: String(value) }); } catch (err) { /* not from the tool */ }
    };
    host.addEventListener('pdh', asked);
    port.onMessage.addListener(m => {
      if (m.type === 'escape') { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return; }
      const el = find(root, m);
      if (!el) { soon(); return; }
      if (m.type === 'click') { clicked = Date.now(); el.click(); }
      else if (m.type === 'toggle') el.open = m.open;
      else if (m.type === 'keydown') el.dispatchEvent(new KeyboardEvent('keydown', { key: m.key, bubbles: true, cancelable: true }));
      else {
        if ('checked' in m) el.checked = m.checked; else if ('value' in m) el.value = m.value;
        el.dispatchEvent(new Event(m.type, { bubbles: true, cancelable: true }));
      }
    });
    port.onDisconnect.addListener(() => { watch.disconnect(); clearTimeout(timer); host.removeEventListener('pdh', asked); });
    port.postMessage({ base: location.href });
    send();
  });
})();
