/* ============================================================
   CaretNeuro — нода-канвас (рабочая поверхность)
   Перетаскивание нод + связи-кривые + панорама/зум поверхности
   + контекстные меню (нода / пустая поверхность). Без бэкенда.
   ============================================================ */
(() => {
  'use strict';
  const wrap = document.querySelector('.canvas-wrap');
  if (!wrap) return;
  const layer = wrap.querySelector('.node-layer');
  const svg = wrap.querySelector('.edges');
  const ns = 'http://www.w3.org/2000/svg';
  const ITEM_SEL = '.node, .sticky, .like-sticker, .board-item';

  let zTop = 6, zBottom = 1, addId = 0, minimap = null, emptyHint = null;

  // связи: [откуда, куда] по data-node
  let links = [
    ['src', 'prompt'],
    ['prompt', 'voice'],
    ['voice', 'video'],
    ['video', 'result'],
  ];

  const el = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };

  /* ---------- связи (в координатах поверхности, не экрана) ---------- */
  const edges = new Map();   // key "a>b" -> { hit, vis, mid:{x,y} }
  const nodeBy = id => layer.querySelector('.node[data-node="' + id + '"]');
  function ptOf(node, port) {
    if (port) return {
      x: node.offsetLeft + port.offsetLeft + port.offsetWidth / 2,
      y: node.offsetTop + port.offsetTop + port.offsetHeight / 2,
    };
    return { x: node.offsetLeft + node.offsetWidth / 2, y: node.offsetTop + node.offsetHeight / 2 };
  }
  const bezier = (p1, p2) => {
    const dx = Math.max(50, Math.abs(p2.x - p1.x) * 0.45);
    return `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`;
  };
  function edgeFor(key) {
    if (!edges.has(key)) {
      const hit = document.createElementNS(ns, 'path'); hit.setAttribute('class', 'edge-hit');
      const vis = document.createElementNS(ns, 'path'); vis.setAttribute('class', 'edge-vis');
      vis.setAttribute('fill', 'none'); vis.setAttribute('stroke', 'url(#edgeGrad)'); vis.setAttribute('stroke-width', '2.5');
      svg.appendChild(hit); svg.appendChild(vis);
      const rec = { hit, vis, mid: { x: 0, y: 0 } };
      hit.addEventListener('mouseenter', () => showEdgeDel(key));
      hit.addEventListener('mousemove', trackEdgeDel);
      hit.addEventListener('mouseleave', hideEdgeDel);
      hit.addEventListener('click', e => { e.stopPropagation(); removeEdge(key); toast('Связь удалена'); });
      hit.addEventListener('contextmenu', e => { e.preventDefault(); e.stopPropagation(); openMenu(buildEdgeMenu(key), e.clientX, e.clientY); });
      edges.set(key, rec);
    }
    return edges.get(key);
  }
  function redraw() {
    links.forEach(([a, b]) => {
      const na = nodeBy(a), nb = nodeBy(b);
      if (!na || !nb) return;
      const p1 = ptOf(na, na.querySelector('.port.out'));
      const p2 = ptOf(nb, nb.querySelector('.port.in'));
      const d = bezier(p1, p2);
      const e = edgeFor(a + '>' + b);
      e.hit.setAttribute('d', d); e.vis.setAttribute('d', d);
      e.mid.x = (p1.x + p2.x) / 2; e.mid.y = (p1.y + p2.y) / 2;
    });
    if (minimap && minimap.classList.contains('open')) renderMinimap();
  }
  function removeEdge(key) {
    const e = edges.get(key);
    if (e) { e.hit.remove(); e.vis.remove(); edges.delete(key); }
    links = links.filter(([a, b]) => a + '>' + b !== key);
    if (hotEdge === key) hideEdgeDel();
    redraw();
  }
  function dropEdges(id) {
    [...links].forEach(([a, b]) => { if (a === id || b === id) removeEdge(a + '>' + b); });
  }
  function connect(outNode, inNode) {
    if (!outNode || !inNode) return false;
    const a = outNode.dataset.node, b = inNode.dataset.node;
    if (a === b) return false;
    if (links.some(([x, y]) => x === a && y === b)) return false;   // без дублей
    links.push([a, b]); redraw(); return true;
  }

  /* крестик удаления связи — следует за курсором по линии, клик по линии удаляет */
  const edgeDel = el('div', 'edge-del', '×');
  edgeDel.style.display = 'none';
  layer.appendChild(edgeDel);
  let hotEdge = null;
  function showEdgeDel(key) { hotEdge = key; const e = edges.get(key); if (e) e.vis.classList.add('hot'); edgeDel.style.display = 'flex'; }
  function trackEdgeDel(ev) { const p = toLayer(ev.clientX, ev.clientY); edgeDel.style.left = p.x + 'px'; edgeDel.style.top = p.y + 'px'; }
  function hideEdgeDel() { if (hotEdge) { const e = edges.get(hotEdge); if (e) e.vis.classList.remove('hot'); } hotEdge = null; edgeDel.style.display = 'none'; }
  function buildEdgeMenu(key) {
    const m = el('div', 'ctx-menu');
    const b = el('button', 'ctx-item ctx-danger', '<span class="ci-ic">🗑</span>Удалить связь');
    b.addEventListener('click', () => { removeEdge(key); closeMenu(); toast('Связь удалена'); });
    m.appendChild(b);
    return m;
  }

  /* ---------- панорама и зум рабочей поверхности ---------- */
  const view = { x: 0, y: 0, k: 1 };
  const zoomLbl = document.querySelector('.board-zoom');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  function applyView() {
    layer.style.transformOrigin = '0 0';
    layer.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    // адаптивная сетка: держим экранный шаг точек в комфортном диапазоне на любом
    // масштабе (степенями двойки), иначе при отдалении точки сливаются в «кашу».
    let g = 24 * view.k;
    while (g < 18) g *= 2;
    while (g > 44) g /= 2;
    const a = clamp(0.035 + 0.055 * view.k, 0.04, 0.09).toFixed(3); // чуть бледнее при отдалении
    wrap.style.backgroundImage = `radial-gradient(circle, rgba(250,240,238,${a}) 1.1px, transparent 1.1px)`;
    wrap.style.backgroundSize = `${g}px ${g}px`;
    wrap.style.backgroundPosition = `${view.x}px ${view.y}px`;
    if (zoomLbl) zoomLbl.textContent = Math.round(view.k * 100) + '%';
  }
  function zoomAt(cx, cy, factor) {
    const nk = clamp(view.k * factor, 0.25, 2.5);
    const r = wrap.getBoundingClientRect();
    const mx = cx - r.left, my = cy - r.top;
    view.x = mx - (mx - view.x) * (nk / view.k);
    view.y = my - (my - view.y) * (nk / view.k);
    view.k = nk;
    applyView();
  }
  function toLayer(cx, cy) {
    const r = wrap.getBoundingClientRect();
    return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k };
  }
  // Ctrl + колесо — масштабируем ТОЛЬКО поверхность
  wrap.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    zoomAt(e.clientX, e.clientY, e.deltaY < 0 ? 1.12 : 0.89);
  }, { passive: false });

  // режим панорамы: зажат пробел или активен инструмент «Рука»
  let space = false;
  const toolNow = () => wrap.querySelector('.dock-tool.active')?.dataset.tool || 'select';
  const placementTools = new Set(['marker', 'folder', 'shape', 'text', 'arrow', 'like', 'comment', 'newfolder']);
  const panMode = () => space || toolNow() === 'hand';
  const setPanCursor = () => {
    wrap.classList.toggle('pan-ready', panMode());
    wrap.classList.toggle('tool-place', placementTools.has(toolNow()));
  };
  addEventListener('keydown', e => {
    if (e.code === 'Space' && !space && !/^(input|textarea)$/i.test(e.target.tagName)) {
      space = true; e.preventDefault(); setPanCursor();
    }
    if (e.key === 'Escape') closeMenu();
  });
  addEventListener('keyup', e => { if (e.code === 'Space') { space = false; setPanCursor(); } });

  // панорама: пробел + ЛКМ (или инструмент «Рука»)
  wrap.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !panMode()) return;
    if (e.target.closest('.board-rail,.board-dock,.board-tr,.board-tl,.ctx-menu')) return;
    e.preventDefault();
    wrap.classList.add('panning');
    const sx = e.clientX, sy = e.clientY, ox = view.x, oy = view.y;
    const mv = ev => { view.x = ox + (ev.clientX - sx); view.y = oy + (ev.clientY - sy); applyView(); };
    const up = () => {
      wrap.classList.remove('panning');
      document.removeEventListener('pointermove', mv);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', mv);
    document.addEventListener('pointerup', up);
  });

  /* ---------- выделение нескольких нод ---------- */
  const selectables = () => [...layer.querySelectorAll(ITEM_SEL)];
  function clearSelection() { selectables().forEach(n => n.classList.remove('selected')); }

  // рамка-выделение: ЛКМ по пустому полю (инструмент «Выбор»)
  wrap.addEventListener('pointerdown', e => {
    if (e.button !== 0 || panMode() || toolNow() !== 'select') return;
    if (e.target.closest(ITEM_SEL + ', .port, .edge-hit, .board-rail, .board-dock, .board-tr, .board-tl, .ctx-menu')) return;
    e.preventDefault();
    clearSelection();
    const start = toLayer(e.clientX, e.clientY);
    const box = el('div', 'marquee');
    layer.appendChild(box);
    const markIn = (x, y, w, h) => selectables().forEach(n => {
      const nx = n.offsetLeft, ny = n.offsetTop, nw = n.offsetWidth, nh = n.offsetHeight;
      n.classList.toggle('selected', nx < x + w && nx + nw > x && ny < y + h && ny + nh > y);
    });
    const mv = ev => {
      const p = toLayer(ev.clientX, ev.clientY);
      const x = Math.min(start.x, p.x), y = Math.min(start.y, p.y);
      const w = Math.abs(p.x - start.x), h = Math.abs(p.y - start.y);
      box.style.left = x + 'px'; box.style.top = y + 'px';
      box.style.width = w + 'px'; box.style.height = h + 'px';
      markIn(x, y, w, h);
    };
    const up = () => {
      box.remove();
      document.removeEventListener('pointermove', mv);
      document.removeEventListener('pointerup', up);
    };
    document.addEventListener('pointermove', mv);
    document.addEventListener('pointerup', up);
  });

  /* ---------- перетаскивание нод / стикеров (за любую часть) ---------- */
  function makeDraggable(node) {
    node.addEventListener('pointerdown', e => {
      if (e.button !== 0 || panMode() || node.classList.contains('locked')) return;
      // интерактивные элементы внутри ноды (порты, кнопки, поля) не должны таскать
      if (e.target.closest('.port, button, input, textarea, a, [contenteditable]')) return;
      e.preventDefault(); e.stopPropagation();
      // если тянем ноду вне выделения — оставляем выделенной только её
      if (!node.classList.contains('selected')) clearSelection();
      node.classList.add('selected');
      // группа перемещения: все выделённые, кроме заблокированных
      const group = selectables().filter(n => n.classList.contains('selected') && !n.classList.contains('locked'));
      group.forEach(n => {
        n.classList.add('dragging');
        n.style.zIndex = ++zTop;
        n._ox = parseFloat(n.style.left) || 0;
        n._oy = parseFloat(n.style.top) || 0;
      });
      const sx = e.clientX, sy = e.clientY;
      const mv = ev => {
        const dx = (ev.clientX - sx) / view.k, dy = (ev.clientY - sy) / view.k;
        group.forEach(n => { n.style.left = (n._ox + dx) + 'px'; n.style.top = (n._oy + dy) + 'px'; });
        redraw();
      };
      const up = () => {
        group.forEach(n => n.classList.remove('dragging'));
        document.removeEventListener('pointermove', mv);
        document.removeEventListener('pointerup', up);
      };
      document.addEventListener('pointermove', mv);
      document.addEventListener('pointerup', up);
    });
  }
  /* ---------- соединение нод: тянем от порта к порту ---------- */
  function initPort(port) {
    port.addEventListener('pointerdown', e => {
      if (e.button !== 0 || panMode()) return;
      e.preventDefault(); e.stopPropagation();
      const node = port.closest('.node');
      if (!node) return;
      const isOut = port.classList.contains('out');
      const start = ptOf(node, port);

      const ghost = document.createElementNS(ns, 'path');
      ghost.setAttribute('class', 'edge-ghost');
      svg.appendChild(ghost);
      wrap.classList.add('connecting');

      // подсветка подходящих целей (порты противоположного типа на других нодах)
      const wantSel = isOut ? '.port.in' : '.port.out';
      const targets = [...layer.querySelectorAll(wantSel)].filter(p => p.closest('.node') !== node);
      targets.forEach(p => p.classList.add('can-drop'));

      let hotPort = null;
      const mv = ev => {
        let end = toLayer(ev.clientX, ev.clientY);
        const under = document.elementFromPoint(ev.clientX, ev.clientY);
        const tp = under && under.closest ? under.closest('.port.can-drop') : null;
        if (hotPort && hotPort !== tp) { hotPort.classList.remove('drop-hot'); hotPort = null; }
        if (tp) { tp.classList.add('drop-hot'); hotPort = tp; end = ptOf(tp.closest('.node'), tp); }
        // рисуем кривую в нужную сторону (out → вправо, in → влево)
        const dx = Math.max(50, Math.abs(end.x - start.x) * 0.45);
        const c1 = isOut ? start.x + dx : start.x - dx;
        const c2 = isOut ? end.x - dx : end.x + dx;
        ghost.setAttribute('d', `M ${start.x} ${start.y} C ${c1} ${start.y}, ${c2} ${end.y}, ${end.x} ${end.y}`);
      };
      const up = () => {
        document.removeEventListener('pointermove', mv);
        document.removeEventListener('pointerup', up);
        ghost.remove();
        wrap.classList.remove('connecting');
        targets.forEach(p => p.classList.remove('can-drop'));
        if (hotPort) {
          hotPort.classList.remove('drop-hot');
          const tNode = hotPort.closest('.node');
          const ok = connect(isOut ? node : tNode, isOut ? tNode : node);
          toast(ok ? 'Ноды соединены' : 'Такая связь уже есть');
        }
      };
      document.addEventListener('pointermove', mv);
      document.addEventListener('pointerup', up);
    });
  }

  function registerNode(node) {
    makeDraggable(node);
    node.querySelectorAll('.port').forEach(initPort);
  }
  /* ---------- сохранение холста между перезагрузками (localStorage) ---------- */
  const store = window.CanvasStore;
  // id холста берём из hash (#id=...) — query-строку dev-сервер срезает, hash остаётся
  const hashParams = new URLSearchParams(location.hash.slice(1));
  let canvasId = hashParams.get('id') || '';
  const sharedNodeId = hashParams.get('node') || '';
  const sharedSnapshot = hashParams.get('snapshot') || '';
  if (!canvasId) {
    // нет id (прямой заход / старая ссылка) — заводим новый холст и фиксируем в URL
    canvasId = store ? store.create() : ('c' + Date.now().toString(36));
    history.replaceState(null, '', '#id=' + encodeURIComponent(canvasId));
  }
  const SKEY = store ? store.keyOf(canvasId) : ('cn_canvas_' + canvasId);
  const titleInput = document.querySelector('.board-title input');
  let saveT = null, restoring = false, applyingHistory = false;
  let historyStates = [], historyIndex = -1, historyReady = false;

  function encodeSnapshot(value) {
    const bytes = new TextEncoder().encode(value);
    let binary = '';
    bytes.forEach(b => { binary += String.fromCharCode(b); });
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeSnapshot(value) {
    try {
      const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
      const binary = atob(padded);
      return new TextDecoder().decode(Uint8Array.from(binary, c => c.charCodeAt(0)));
    } catch (e) { return ''; }
  }

  function safeItemFromHTML(html) {
    if (typeof html !== 'string' || html.length > 120000) return null;
    const tpl = document.createElement('template');
    tpl.innerHTML = html.trim();
    const root = tpl.content.firstElementChild;
    if (!root || !root.matches(ITEM_SEL)) return null;
    const blocked = new Set(['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'LINK', 'META', 'FORM']);
    [...root.querySelectorAll('*')].forEach(node => {
      if (blocked.has(node.tagName)) { node.remove(); return; }
      [...node.attributes].forEach(attr => {
        const name = attr.name.toLowerCase(), value = attr.value;
        if (name.startsWith('on') || name === 'srcdoc') node.removeAttribute(attr.name);
        else if ((name === 'src' || name === 'href') && !/^(?:assets\/|#)/.test(value)) node.removeAttribute(attr.name);
        else if (name === 'style' && /(?:expression|javascript:|url\((?!["']?assets\/))/i.test(value)) node.removeAttribute('style');
      });
    });
    [...root.attributes].forEach(attr => { if (attr.name.toLowerCase().startsWith('on')) root.removeAttribute(attr.name); });
    return root;
  }

  function serialize() {
    return {
      title: titleInput ? titleInput.value : '',
      view: { x: view.x, y: view.y, k: view.k },
      links,
      items: [...layer.querySelectorAll(ITEM_SEL)].map(n => {
        const c = n.cloneNode(true);
        c.classList.remove('selected', 'dragging');   // временные классы не сохраняем
        return c.outerHTML;
      }),
    };
  }
  function save() {
    if (restoring) return;
    const state = serialize();
    try { localStorage.setItem(SKEY, JSON.stringify(state)); } catch (e) {}
    // обновляем карточку холста в библиотеке (название + кол-во нод + время)
    if (store) store.touch(canvasId, { title: state.title || 'Без названия', nodes: layer.querySelectorAll('.node').length });
    if (historyReady && !applyingHistory) recordHistory(state);
  }
  function scheduleSave() { clearTimeout(saveT); saveT = setTimeout(save, 350); }
  function applyState(st, wireNodes) {
    if (!st || !Array.isArray(st.items)) return false;
    restoring = true;
    layer.querySelectorAll(ITEM_SEL).forEach(n => n.remove());
    edges.forEach(e => { e.hit.remove(); e.vis.remove(); }); edges.clear();
    st.items.forEach(html => { const item = safeItemFromHTML(html); if (item) layer.appendChild(item); });
    const ids = new Set([...layer.querySelectorAll('[data-node]')].map(n => n.dataset.node));
    links = Array.isArray(st.links) ? st.links.filter(x => Array.isArray(x) && x.length === 2 && ids.has(String(x[0])) && ids.has(String(x[1]))) : [];
    if (st.view) {
      view.x = Number.isFinite(+st.view.x) ? clamp(+st.view.x, -100000, 100000) : 0;
      view.y = Number.isFinite(+st.view.y) ? clamp(+st.view.y, -100000, 100000) : 0;
      view.k = Number.isFinite(+st.view.k) ? clamp(+st.view.k, .25, 2.5) : 1;
    }
    if (titleInput && typeof st.title === 'string') titleInput.value = st.title;
    // восстановить счётчики z-index и id, чтобы новые ноды не конфликтовали
    let maxZ = 1, maxId = 0;
    layer.querySelectorAll(ITEM_SEL).forEach(n => {
      const z = parseInt(n.style.zIndex) || 0; if (z > maxZ) maxZ = z;
      const m = /-(\d+)$/.exec(n.dataset.node || ''); if (m) maxId = Math.max(maxId, +m[1]);
    });
    zTop = Math.max(zTop, maxZ); addId = Math.max(addId, maxId);
    if (wireNodes) layer.querySelectorAll(ITEM_SEL).forEach(registerNode);
    restoring = false;
    applyView(); redraw(); autosizeTitle(); updateEmpty();
    return true;
  }
  function restore() {
    let raw = sharedSnapshot ? decodeSnapshot(sharedSnapshot) : '';
    if (!raw) { try { raw = localStorage.getItem(SKEY); } catch (e) { return false; } }
    if (!raw) return false;
    let st; try { st = JSON.parse(raw); } catch (e) { return false; }
    const ok = applyState(st, false);
    if (ok && sharedSnapshot) try { localStorage.setItem(SKEY, JSON.stringify(serialize())); } catch (e) {}
    return ok;
  }

  function updateHistoryButtons() {
    const undo = wrap.querySelector('[data-undo]'), redo = wrap.querySelector('[data-redo]');
    if (undo) undo.disabled = historyIndex <= 0;
    if (redo) redo.disabled = historyIndex < 0 || historyIndex >= historyStates.length - 1;
  }
  function recordHistory(state) {
    const raw = JSON.stringify(state);
    if (historyStates[historyIndex] === raw) return;
    historyStates = historyStates.slice(0, historyIndex + 1);
    historyStates.push(raw);
    if (historyStates.length > 50) historyStates.shift();
    historyIndex = historyStates.length - 1;
    updateHistoryButtons();
  }
  function goHistory(delta) {
    const next = historyIndex + delta;
    if (next < 0 || next >= historyStates.length) return;
    historyIndex = next; applyingHistory = true;
    applyState(JSON.parse(historyStates[historyIndex]), true);
    try { localStorage.setItem(SKEY, historyStates[historyIndex]); } catch (e) {}
    applyingHistory = false; updateHistoryButtons();
  }

  /* ---------- название холста: автосайз под текст ---------- */
  function autosizeTitle() {
    if (!titleInput) return;
    let s = autosizeTitle._s;
    if (!s) {
      s = autosizeTitle._s = document.createElement('span');
      s.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;white-space:pre;';
      s.style.font = getComputedStyle(titleInput).font || '700 14.5px Manrope, sans-serif';
      document.body.appendChild(s);
    }
    s.textContent = titleInput.value || titleInput.placeholder || '';
    titleInput.style.width = Math.min(340, Math.max(30, s.offsetWidth + 4)) + 'px';
  }

  // есть сохранённое состояние — восстанавливаем; иначе это новый холст:
  // очищаем демо-ноды и СРАЗУ сохраняем, чтобы холст всегда был в библиотеке
  if (!restore()) {
    links = [];
    layer.querySelectorAll(ITEM_SEL).forEach(n => n.remove());
    save();
  }
  layer.querySelectorAll(ITEM_SEL).forEach(registerNode);
  autosizeTitle();
  historyReady = true;
  recordHistory(serialize());

  // автосохранение: любые изменения нод (позиция / добавление / удаление / связи) + название
  const mo = new MutationObserver(scheduleSave);
  mo.observe(layer, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['style', 'class'] });
  if (titleInput) titleInput.addEventListener('input', () => { autosizeTitle(); scheduleSave(); });

  // «Удалить» в меню логотипа — спрашиваем подтверждение, затем удаляем холст
  document.querySelector('[data-delete-canvas]')?.addEventListener('click', async () => {
    const name = titleInput ? (titleInput.value || 'Без названия') : 'Без названия';
    const ok = window.cnConfirm
      ? await window.cnConfirm({ title: 'Удалить холст?', message: '«' + name + '» будет удалён без возможности восстановления.', okText: 'Удалить', cancelText: 'Отмена' })
      : true;
    if (!ok) return;
    if (store) store.remove(canvasId);
    else { try { localStorage.removeItem(SKEY); } catch (e) {} }
    location.href = 'canvas.html';
  });

  document.querySelector('[data-share-canvas]')?.addEventListener('click', async () => {
    save();
    const url = new URL(location.href);
    const params = new URLSearchParams();
    params.set('id', canvasId);
    params.set('snapshot', encodeSnapshot(JSON.stringify(serialize())));
    url.hash = params.toString();
    if (url.href.length > 60000) { toast('Холст слишком большой для ссылки — экспортируйте его файлом'); return; }
    const ok = await copyText(url.href);
    toast(ok ? 'Ссылка-снимок холста скопирована' : 'Не удалось скопировать ссылку');
  });
  document.querySelector('[data-team-canvas]')?.addEventListener('click', () => {
    toast('Командный режим станет доступен после подключения backend');
  });

  /* ---------- инструменты нижней панели ---------- */
  function activateTool(name) {
    wrap.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === name));
    setPanCursor();
  }
  wrap.querySelectorAll('[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => {
      activateTool(btn.dataset.tool);
      if (placementTools.has(btn.dataset.tool)) toast('Щёлкните по холсту, чтобы добавить элемент');
    });
  });

  wrap.addEventListener('pointerdown', e => {
    const type = toolNow();
    if (e.button !== 0 || !placementTools.has(type)) return;
    if (e.target.closest(ITEM_SEL + ', .port, .edge-hit, .board-rail, .board-dock, .board-tr, .board-tl, .ctx-menu')) return;
    e.preventDefault();
    e.stopPropagation();
    const p = toLayer(e.clientX, e.clientY);
    const item = spawnBoardItem(type, p.x, p.y);
    activateTool('select');
    const editable = item?.querySelector('[contenteditable]');
    if (editable) setTimeout(() => editable.focus(), 0);
  });

  /* ---------- масштаб через левую панель ---------- */
  wrap.querySelectorAll('[data-zoom]').forEach(btn => {
    btn.addEventListener('click', () => {
      const r = wrap.getBoundingClientRect();
      zoomAt(r.left + r.width / 2, r.top + r.height / 2, btn.dataset.zoom === 'in' ? 1.15 : 0.87);
    });
  });
  wrap.querySelector('[data-fit]')?.addEventListener('click', () => {
    const items = selectables();
    if (!items.length) { view.x = 0; view.y = 0; view.k = 1; applyView(); return; }
    const minX = Math.min(...items.map(n => n.offsetLeft));
    const minY = Math.min(...items.map(n => n.offsetTop));
    const maxX = Math.max(...items.map(n => n.offsetLeft + n.offsetWidth));
    const maxY = Math.max(...items.map(n => n.offsetTop + n.offsetHeight));
    const r = wrap.getBoundingClientRect(), pad = Math.min(110, r.width * .12);
    const k = clamp(Math.min((r.width - pad * 2) / Math.max(1, maxX - minX), (r.height - pad * 2) / Math.max(1, maxY - minY)), .25, 1.5);
    view.k = k;
    view.x = r.width / 2 - ((minX + maxX) / 2) * k;
    view.y = r.height / 2 - ((minY + maxY) / 2) * k;
    applyView(); scheduleSave();
  });
  wrap.querySelector('[data-undo]')?.addEventListener('click', () => goHistory(-1));
  wrap.querySelector('[data-redo]')?.addEventListener('click', () => goHistory(1));

  minimap = el('div', 'board-minimap');
  minimap.setAttribute('aria-hidden', 'true');
  wrap.appendChild(minimap);
  function renderMinimap() {
    if (!minimap) return;
    const items = selectables();
    minimap.innerHTML = '';
    if (!items.length) return;
    const minX = Math.min(...items.map(n => n.offsetLeft));
    const minY = Math.min(...items.map(n => n.offsetTop));
    const maxX = Math.max(...items.map(n => n.offsetLeft + n.offsetWidth));
    const maxY = Math.max(...items.map(n => n.offsetTop + n.offsetHeight));
    const w = Math.max(1, maxX - minX), h = Math.max(1, maxY - minY);
    items.forEach(n => {
      const dot = el('span', n.classList.contains('node') ? 'mini-node' : 'mini-item');
      dot.style.left = ((n.offsetLeft - minX) / w * 100) + '%';
      dot.style.top = ((n.offsetTop - minY) / h * 100) + '%';
      dot.style.width = Math.max(4, n.offsetWidth / w * 100) + '%';
      dot.style.height = Math.max(4, n.offsetHeight / h * 100) + '%';
      minimap.appendChild(dot);
    });
  }
  wrap.querySelector('[data-minimap]')?.addEventListener('click', e => {
    const open = minimap.classList.toggle('open');
    e.currentTarget.setAttribute('aria-pressed', open ? 'true' : 'false');
    if (open) renderMinimap();
  });

  /* ---------- добавление ноды (шаблоны в JS — работают и на пустом холсте) ---------- */
  const TPL = {
    prompt: { title: 'Промт', ic: '›', tag: 'вход', ports: 'io',
      body: '<div class="nb-text">Опишите, что хотите создать…</div>' },
    image: { title: 'Генерация изображений', ic: '▢', ports: 'io', cls: 'node-gen',
      body: '<div class="ngb-placeholder">Опишите, что хотите создать…</div>' +
        '<div class="node-gen-foot">' +
          '<button class="ngb-plus" aria-label="Прикрепить">+</button>' +
          '<div class="ngb-row">' +
            '<button class="ngb-pill"><span class="model-ic model-ic--sm"><i style="-webkit-mask-image:url(assets/model-icons/openai.svg);mask-image:url(assets/model-icons/openai.svg)"></i></span>GPT Image 2</button>' +
            '<div class="ngb-count" data-count-ctl><button data-dir="down" aria-label="Меньше">−</button><span><span data-count-val>1</span>/4</span><button data-dir="up" aria-label="Больше">+</button></div>' +
            '<button class="ngb-settings" aria-label="Настройки">≡</button>' +
            '<button class="ngb-badge" aria-label="Сгенерировать"><span>✦</span></button>' +
          '</div>' +
        '</div>' },
    video: { title: 'Генерация видео', ic: '▶', ports: 'io', cls: 'node-gen',
      body: '<div class="ngb-placeholder">Опишите, что хотите создать…</div>' +
        '<div class="node-gen-foot">' +
          '<button class="ngb-plus" aria-label="Прикрепить">+</button>' +
          '<div class="ngb-row">' +
            '<button class="ngb-pill"><span class="model-ic model-ic--sm"><i style="-webkit-mask-image:url(assets/model-icons/bytedance.svg);mask-image:url(assets/model-icons/bytedance.svg)"></i></span>Seedance 2.0</button>' +
            '<div class="ngb-count" data-count-ctl><button data-dir="down" aria-label="Меньше">−</button><span><span data-count-val>1</span>/4</span><button data-dir="up" aria-label="Больше">+</button></div>' +
            '<button class="ngb-settings" aria-label="Настройки">≡</button>' +
            '<button class="ngb-badge" aria-label="Сгенерировать"><span>✦</span></button>' +
          '</div>' +
        '</div>' },
    voice: { title: 'Генератор голоса', ic: '♪', tag: 'Eleven V3', ports: 'io', cls: 'node-voice',
      body: '<div class="voice-row"><span class="orb" aria-hidden="true"></span><span class="vr-meta"><b>Пресет голоса</b><small>Tallulah · RU</small></span></div><div class="nb-bar"><span>Озвучка</span><span class="grad-text">▶</span></div>' },
    llm: { title: 'LLM-ассистент', ic: '✦', tag: 'LLM', ports: 'io',
      body: '<div class="nb-text">Опишите задачу для ассистента…</div>' },
    folder: { title: 'Папка', ic: '▤', tag: 'группа', ports: 'io',
      body: '<div class="nb-text">Сгруппируйте ноды в папку…</div>' },
    upload: { title: 'Загрузка', ic: '⤒', tag: 'файл', ports: 'o',
      body: '<div class="media-ph"><span class="add">+</span><span class="ic">⤒</span><span class="lbl">Перетащите файл</span></div>' },
    assets: { title: 'Ассеты', ic: '▢', tag: 'библиотека', ports: 'o',
      body: '<div class="media-ph"><span class="add">+</span><span class="ic">▢</span><span class="lbl">Выберите ассет</span></div>' },
  };
  function buildNode(type) {
    const t = TPL[type] || TPL.prompt;
    const node = el('div', 'node' + (t.cls ? ' ' + t.cls : ''));
    node.dataset.node = type + '-' + (++addId);
    let ports = '';
    if (t.ports.includes('i')) ports += '<span class="port in"></span>';
    if (t.ports.includes('o')) ports += '<span class="port out"></span>';
    node.innerHTML =
      `<div class="node-head"><span class="nh-ic">${t.ic}</span>${t.title}${t.tag ? `<span class="nh-tag">${t.tag}</span>` : ''}</div>` +
      `<div class="node-body">${t.body}</div>` + ports;
    return node;
  }
  function spawnNode(type, lx, ly) {
    const node = buildNode(type);
    if (lx == null) {
      const r = wrap.getBoundingClientRect();
      const c = toLayer(r.left + r.width / 2 + (Math.random() * 120 - 60), r.top + r.height / 2 + (Math.random() * 120 - 60));
      lx = c.x; ly = c.y;
    }
    node.style.left = lx + 'px';
    node.style.top = ly + 'px';
    node.style.zIndex = ++zTop;
    layer.appendChild(node);
    registerNode(node);
    updateEmpty();
    return node;
  }

  function spawnBoardItem(type, lx, ly) {
    if (type === 'folder' || type === 'newfolder') {
      const node = spawnNode('folder', lx - 130, ly - 65);
      toast('Папка добавлена');
      return node;
    }

    const specs = {
      marker:  { cls: 'board-mark', dx: 90, dy: 11, html: '<span aria-hidden="true"></span>' },
      shape:   { cls: 'board-shape', dx: 60, dy: 45, html: '<span>Фигура</span>' },
      text:    { cls: 'board-text', dx: 90, dy: 22, html: '<span class="board-item-handle" aria-hidden="true">⋮⋮</span><span class="board-editable" contenteditable="true" role="textbox" aria-label="Текст на холсте">Текст</span>' },
      arrow:   { cls: 'board-arrow', dx: 30, dy: 30, html: '<span aria-hidden="true">↗</span>' },
      like:    { cls: 'like-sticker', dx: 16, dy: 16, html: '👍' },
      comment: { cls: 'sticky sticky--white', dx: 95, dy: 74, html: '<span class="board-editable" contenteditable="true" role="textbox" aria-label="Комментарий">Комментарий…</span><span class="st-author">@you</span>' },
    };
    const spec = specs[type];
    if (!spec) return null;
    const item = el('div', 'board-item ' + spec.cls, spec.html);
    item.dataset.node = type + '-' + (++addId);
    item.style.left = (lx - spec.dx) + 'px';
    item.style.top = (ly - spec.dy) + 'px';
    item.style.zIndex = ++zTop;
    layer.appendChild(item);
    registerNode(item);
    updateEmpty();
    toast('Элемент добавлен');
    return item;
  }
  // «+» в нижнем баре — открывает меню выбора ноды (как ПКМ по пустому полю)
  wrap.querySelectorAll('[data-add]').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const r = wrap.getBoundingClientRect();
      const c = toLayer(r.left + r.width / 2, r.top + r.height / 2);   // новая нода — в центре холста
      const br = btn.getBoundingClientRect();
      openMenu(buildAddMenu(c.x, c.y), br.left, br.top - 8);            // меню над кнопкой (openMenu сам впишет в экран)
    });
  });

  /* подсказка пустого холста (исчезает, как только появилась нода) */
  emptyHint = el('div', 'board-empty',
    '<span class="be-ic">＋</span><b>Пустой холст</b>' +
    '<span class="be-sub">Выберите инструмент снизу, щёлкните по полю или нажмите <b>＋</b>, чтобы добавить ноду</span>');
  wrap.appendChild(emptyHint);
  function updateEmpty() { if (emptyHint) emptyHint.style.display = layer.querySelector(ITEM_SEL) ? 'none' : 'flex'; }

  /* ---------- тост ---------- */
  let toastEl = null, toastT = null;
  function toast(msg) {
    if (!toastEl) { toastEl = el('div', 'board-toast'); document.body.appendChild(toastEl); }
    toastEl.textContent = msg;
    void toastEl.offsetWidth;
    toastEl.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => toastEl.classList.remove('show'), 1800);
  }
  async function copyText(t) {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(t);
        return true;
      }
      const area = document.createElement('textarea');
      area.value = t;
      area.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      return ok;
    } catch (e) { return false; }
  }

  /* ---------- контекстные меню ---------- */
  let activeMenu = null;
  function closeMenu() {
    if (!activeMenu) return;
    const m = activeMenu; activeMenu = null;
    m.classList.remove('open');
    setTimeout(() => m.remove(), 150);
  }
  function openMenu(menu, x, y) {
    // убираем любое прежнее меню мгновенно — два меню не сосуществуют
    document.querySelectorAll('.ctx-menu').forEach(m => m.remove());
    activeMenu = null;
    document.body.appendChild(menu);
    menu.style.left = '-9999px'; menu.style.top = '0px';
    const r = menu.getBoundingClientRect();
    const px = clamp(x, 8, innerWidth - r.width - 10);
    const py = clamp(y, 8, innerHeight - r.height - 10);
    menu.style.left = px + 'px';
    menu.style.top = py + 'px';
    void menu.offsetWidth;           // reflow → анимация раскрытия
    menu.classList.add('open');
    activeMenu = menu;
  }

  // меню по правому клику на ноде
  function buildNodeMenu(node) {
    const m = el('div', 'ctx-menu');
    const locked = node.classList.contains('locked');
    const rows = [
      ['dup', '⧉', 'Дублировать'],
      ['back', '⤓', 'На задний план'],
      ['front', '⤒', 'На передний план'],
      ['share', '↗', 'Поделиться ссылкой на ноду'],
      ['copy', '⧉', 'Копировать'],
      ['lock', locked ? '🔓' : '🔒', locked ? 'Разблокировать' : 'Заблокировать'],
      ['sep'],
      ['del', '🗑', 'Удалить', 'danger'],
    ];
    rows.forEach(r => {
      if (r[0] === 'sep') { m.appendChild(el('div', 'ctx-sep')); return; }
      const b = el('button', 'ctx-item' + (r[3] === 'danger' ? ' ctx-danger' : ''),
        `<span class="ci-ic">${r[1]}</span>${r[2]}`);
      b.addEventListener('click', () => { nodeAction(r[0], node); closeMenu(); });
      m.appendChild(b);
    });
    return m;
  }
  function nodeAction(act, node) {
    if (act === 'dup') {
      const c = node.cloneNode(true);
      c.dataset.node = 'copy-' + (++addId);
      c.classList.remove('locked', 'dragging');
      c.style.left = ((parseFloat(node.style.left) || 0) + 28) + 'px';
      c.style.top = ((parseFloat(node.style.top) || 0) + 28) + 'px';
      c.style.zIndex = ++zTop;
      layer.appendChild(c); registerNode(c);
      toast('Нода продублирована');
    } else if (act === 'front') { node.style.zIndex = ++zTop; toast('На передний план'); }
    else if (act === 'back') { node.style.zIndex = --zBottom; toast('На задний план'); }
    else if (act === 'share') {
      const url = new URL(location.href);
      const params = new URLSearchParams();
      params.set('id', canvasId);
      params.set('node', node.dataset.node || 'node');
      params.set('snapshot', encodeSnapshot(JSON.stringify(serialize())));
      url.hash = params.toString();
      if (url.href.length > 60000) toast('Холст слишком большой для ссылки');
      else copyText(url.href).then(ok => toast(ok ? 'Ссылка-снимок элемента скопирована' : 'Не удалось скопировать ссылку'));
    }
    else if (act === 'copy') {
      copyText(node.textContent.trim()).then(ok => toast(ok ? 'Скопировано' : 'Не удалось скопировать'));
    }
    else if (act === 'lock') { node.classList.toggle('locked'); toast(node.classList.contains('locked') ? 'Нода заблокирована' : 'Нода разблокирована'); }
    else if (act === 'del') { dropEdges(node.dataset.node); node.remove(); redraw(); updateEmpty(); toast('Нода удалена'); }
  }

  // меню по правому клику на пустой поверхности — добавление ноды
  function buildAddMenu(lx, ly) {
    const m = el('div', 'ctx-menu ctx-add-menu');
    const list = el('div', 'ctx-add'); m.appendChild(list);

    const ICO = 'assets/node-icons/';
    const groups = [
      [null, [
        ['prompt', 'prompt', 'Промт'],
        ['image', 'image', 'Генератор изображений'],
        ['video', 'video', 'Генератор видео'],
        ['voice', 'voice', 'Генератор голоса'],
        ['llm', 'llm', 'LLM-ассистент'],
        ['folder', 'folder', 'Папки'],
      ]],
      ['Источники', [
        ['upload', 'upload', 'Загрузить'],
        ['assets', 'assets', 'Ассеты'],
      ]],
    ];
    groups.forEach(([cap, items]) => {
      if (cap) list.appendChild(el('div', 'ctx-cap', cap));
      items.forEach(it => {
        const b = el('button', 'ctx-item ctx-add-item',
          `<span class="ci-emoji"><img src="${ICO}${it[1]}.svg" alt="" draggable="false"></span>${it[2]}` +
          (it[3] ? `<span class="ci-badge">${it[3]}</span>` : ''));
        b.addEventListener('click', () => { spawnNode(it[0], lx, ly); closeMenu(); toast('Нода добавлена'); });
        list.appendChild(b);
      });
    });
    return m;
  }

  wrap.addEventListener('contextmenu', e => {
    if (e.target.closest('.board-rail,.board-dock,.board-tr,.board-tl')) return;
    e.preventDefault();
    const node = e.target.closest(ITEM_SEL);
    if (node) openMenu(buildNodeMenu(node), e.clientX, e.clientY);
    else { const p = toLayer(e.clientX, e.clientY); openMenu(buildAddMenu(p.x, p.y), e.clientX, e.clientY); }
  });
  document.addEventListener('pointerdown', e => {
    if (activeMenu && !e.target.closest('.ctx-menu')) closeMenu();
  });

  /* ---------- первичная отрисовка (фолбэки на throttling rAF) ---------- */
  updateEmpty();
  applyView();
  redraw();
  if (sharedNodeId) {
    const safeId = sharedNodeId.replace(/"/g, '\\"');
    const shared = layer.querySelector('[data-node="' + safeId + '"]');
    if (shared) {
      clearSelection();
      shared.classList.add('selected');
      const r = wrap.getBoundingClientRect();
      view.x = r.width / 2 - (shared.offsetLeft + shared.offsetWidth / 2) * view.k;
      view.y = r.height / 2 - (shared.offsetTop + shared.offsetHeight / 2) * view.k;
      applyView();
      toast('Открыт элемент по ссылке');
    }
  }
  requestAnimationFrame(() => requestAnimationFrame(redraw));
  setTimeout(redraw, 60);
  setTimeout(redraw, 300);
  window.addEventListener('load', redraw);
  window.addEventListener('resize', redraw);
})();
