/* ============================================================
   CaretNeuro — хранилище холстов (localStorage, без бэкенда)
   Список холстов + состояние каждого. Используется галереей
   (canvas.html) и рабочей поверхностью (canvas-board.html).
   ============================================================ */
(function () {
  'use strict';
  var LIST = 'cn_canvas_list';

  function read(k, def) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : def; }
    catch (e) { return def; }
  }
  function write(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
  function list() { var a = read(LIST, []); return Array.isArray(a) ? a : []; }
  function saveList(a) { write(LIST, a); }
  function keyOf(id) { return 'cn_canvas_' + id; }
  function newId() { return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }

  // создать запись холста и вернуть его id
  function create(title) {
    var id = newId();
    var a = list();
    a.unshift({ id: id, title: title || 'Без названия', nodes: 0, updatedAt: Date.now() });
    saveList(a);
    return id;
  }

  // обновить метаданные холста (название/кол-во нод) + поднять наверх по времени
  function touch(id, meta) {
    var a = list();
    var i = -1;
    for (var k = 0; k < a.length; k++) { if (a[k].id === id) { i = k; break; } }
    var entry;
    if (i === -1) { entry = { id: id, title: 'Без названия', nodes: 0 }; }
    else { entry = a.splice(i, 1)[0]; }
    if (meta) { for (var m in meta) if (Object.prototype.hasOwnProperty.call(meta, m)) entry[m] = meta[m]; }
    entry.updatedAt = Date.now();
    a.unshift(entry);
    saveList(a);
  }

  function remove(id) {
    saveList(list().filter(function (c) { return c.id !== id; }));
    try { localStorage.removeItem(keyOf(id)); } catch (e) {}
  }

  function loadBoard(id) { return read(keyOf(id), null); }
  function saveBoard(id, state) { write(keyOf(id), state); }

  window.CanvasStore = {
    list: list, create: create, touch: touch, remove: remove,
    loadBoard: loadBoard, saveBoard: saveBoard, keyOf: keyOf, newId: newId
  };
})();
