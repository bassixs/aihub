/* ============================================================
   CaretNeuro — клиентский движок демонстрационного интерфейса.
   Без бэкенда: сетевые действия явно помечаются как демо. Деградирует без GSAP.
   ============================================================ */
(() => {
  'use strict';
  const docEl = document.documentElement;
  docEl.classList.add('js');

  const $  = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const reduce  = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasGsap = typeof gsap !== 'undefined' && typeof ScrollTrigger !== 'undefined';
  const motion  = hasGsap && !reduce;
  if (hasGsap) gsap.registerPlugin(ScrollTrigger);

  let globalToast = null, globalToastTimer = null;
  window.cnToast = function (message) {
    if (!globalToast) {
      globalToast = document.createElement('div');
      globalToast.className = 'cn-toast';
      globalToast.setAttribute('role', 'status');
      globalToast.setAttribute('aria-live', 'polite');
      document.body.appendChild(globalToast);
    }
    globalToast.textContent = message;
    void globalToast.offsetWidth;
    globalToast.classList.add('show');
    clearTimeout(globalToastTimer);
    globalToastTimer = setTimeout(() => globalToast.classList.remove('show'), 2600);
  };
  const trapModalTab = (root, e) => {
    if (e.key !== 'Tab') return;
    const focusable = $$('button:not([disabled]),a[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])', root).filter(x => x.offsetParent !== null);
    if (!focusable.length) return;
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  /* ---------- Lenis плавный скролл ---------- */
  if (typeof Lenis !== 'undefined' && !reduce) {
    const lenis = new Lenis({ duration: 1.1, smoothWheel: true });
    const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
    if (hasGsap) lenis.on('scroll', ScrollTrigger.update);
  }

  /* ---------- прелоадер ---------- */
  const pre = $('[data-preloader]');
  if (pre) {
    let show = true;
    try {
      const nav = performance.getEntriesByType('navigation')[0];
      const reload = !!nav && nav.type === 'reload';
      show = reload || !sessionStorage.getItem('cn_visited');
      sessionStorage.setItem('cn_visited', '1');
    } catch (e) {}
    if (!show) { pre.style.display = 'none'; }
    else {
      const counter = $('[data-pre-count]', pre);
      let n = 0;
      const tick = setInterval(() => {
        n = Math.min(100, n + Math.floor(Math.random() * 16) + 4);
        if (counter) counter.textContent = n;
        if (n >= 100) {
          clearInterval(tick);
          setTimeout(() => {
            if (motion) gsap.to(pre, { yPercent: -102, duration: .9, ease: 'expo.inOut', onComplete: () => pre.style.display = 'none' });
            else { pre.style.opacity = '0'; setTimeout(() => pre.style.display = 'none', 300); }
          }, 200);
        }
      }, 120);
    }
  }

  /* ---------- шапка: скрытие при скролле ---------- */
  const head = $('[data-header]');
  if (head) {
    let last = 0;
    addEventListener('scroll', () => {
      const y = scrollY;
      head.classList.toggle('scrolled', y > 20);
      if (y > last && y > 320) head.classList.add('head-hidden');
      else head.classList.remove('head-hidden');
      last = y;
    }, { passive: true });
  }

  /* ---------- прогресс ---------- */
  const prog = $('[data-progress]');
  if (prog) addEventListener('scroll', () => {
    const h = document.body.scrollHeight - innerHeight;
    prog.style.transform = `scaleX(${h > 0 ? scrollY / h : 0})`;
  }, { passive: true });

  /* ---------- бургер ---------- */
  const burger = $('[data-burger]');
  if (burger) {
    const toggle = (open) => {
      docEl.classList.toggle('menu-open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    burger.addEventListener('click', () => toggle(!docEl.classList.contains('menu-open')));
    $$('.menu-link').forEach(l => l.addEventListener('click', () => toggle(false)));
  }

  /* ---------- дублирование бегущей строки ---------- */
  $$('[data-marquee] .marquee-track').forEach(track => {
    if (track.children.length === 1) track.appendChild(track.firstElementChild.cloneNode(true));
  });

  /* ---------- разбивка hero на буквы (для GSAP) ---------- */
  if (motion) {
    $$('[data-split]').forEach(el => {
      const text = el.textContent;
      el.innerHTML = '';
      [...text].forEach(ch => {
        const span = document.createElement('span');
        span.className = 'char';
        span.textContent = ch === ' ' ? ' ' : ch;
        el.appendChild(span);
      });
    });
  }

  /* ---------- анимации появления ---------- */
  if (motion) {
    $$('[data-split]').forEach(line => {
      gsap.from(line.querySelectorAll('.char'), {
        yPercent: 115, duration: 1, ease: 'expo.out', stagger: 0.022,
        scrollTrigger: { trigger: line, start: 'top 88%' }
      });
    });
    $$('[data-reveal]').forEach(el => {
      gsap.from(el, {
        y: 38, opacity: 0, duration: 1, ease: 'expo.out',
        delay: parseFloat(el.dataset.delay) || 0,
        scrollTrigger: { trigger: el, start: 'top 90%' }
      });
    });
    $$('[data-count]').forEach(el => {
      const end = parseFloat(el.dataset.count);
      const dec = parseInt(el.dataset.decimals) || 0;
      const pre = el.dataset.prefix || '', suf = el.dataset.suffix || '';
      const obj = { v: 0 };
      gsap.to(obj, {
        v: end, duration: 2, ease: 'expo.out',
        scrollTrigger: { trigger: el, start: 'top 92%' },
        onUpdate: () => el.textContent = pre + obj.v.toFixed(dec) + suf
      });
    });
  } else {
    $$('[data-count]').forEach(el => {
      const dec = parseInt(el.dataset.decimals) || 0;
      el.textContent = (el.dataset.prefix || '') + parseFloat(el.dataset.count).toFixed(dec) + (el.dataset.suffix || '');
    });
  }

  /* ---------- аккордеон ---------- */
  $$('.acc-item').forEach(item => {
    const btn = $('.acc-btn', item), panel = $('.acc-panel', item);
    if (!btn || !panel) return;
    if (!panel.id) panel.id = 'acc-' + Math.random().toString(36).slice(2, 9);
    btn.setAttribute('aria-controls', panel.id);
    btn.setAttribute('aria-expanded', item.classList.contains('open') ? 'true' : 'false');
    btn.addEventListener('click', () => {
      const open = item.classList.contains('open');
      $$('.acc-item.open').forEach(o => {
        o.classList.remove('open');
        $('.acc-panel', o).style.maxHeight = null;
        $('.acc-btn', o)?.setAttribute('aria-expanded', 'false');
      });
      if (!open) { item.classList.add('open'); panel.style.maxHeight = panel.scrollHeight + 'px'; btn.setAttribute('aria-expanded', 'true'); }
    });
  });

  /* ---------- переключатель оплаты (тарифы) ---------- */
  const bill = $('[data-bill]');
  if (bill) {
    $$('button', bill).forEach(x => { x.setAttribute('role', 'tab'); x.setAttribute('aria-selected', x.classList.contains('active') ? 'true' : 'false'); });
    bill.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      $$('button', bill).forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      $$('button', bill).forEach(x => { const on = x === b; x.setAttribute('aria-selected', on ? 'true' : 'false'); x.tabIndex = on ? 0 : -1; });
      const yearly = b.dataset.period === 'year';
      $$('[data-month]').forEach(el => el.classList.toggle('hide-desktop', yearly) || (el.style.display = yearly ? 'none' : ''));
      $$('[data-year]').forEach(el => el.style.display = yearly ? '' : 'none');
    });
  }

  /* ---------- показать/скрыть пароль ---------- */
  $$('.toggle-eye').forEach(btn => {
    btn.addEventListener('click', () => {
      const inp = btn.parentElement.querySelector('input');
      if (!inp) return;
      inp.type = inp.type === 'password' ? 'text' : 'password';
      btn.textContent = inp.type === 'password' ? '👁' : '✕';
      btn.setAttribute('aria-label', inp.type === 'password' ? 'Показать пароль' : 'Скрыть пароль');
    });
  });

  /* ---------- demo-сабмит форм авторизации ---------- */
  $$('[data-auth-form]').forEach(form => {
    form.addEventListener('submit', e => {
      e.preventDefault();
      if (!form.checkValidity()) {
        form.reportValidity();
        return;
      }
      const card = form.closest('.auth-card');
      if (card) {
        form.reset();
        card.classList.add('sent');
        const success = $('.auth-success', card);
        if (success) setTimeout(() => success.focus(), 0);
      }
    });
  });
  $$('[data-demo-vk]').forEach(btn => btn.addEventListener('click', () => window.cnToast('VK ID будет доступен после подключения OAuth')));
  $$('[data-reset-password]').forEach(btn => btn.addEventListener('click', () => window.cnToast('Восстановление пароля требует backend и почтового сервиса')));

  /* ---------- чипы промта (студия) ---------- */
  $$('[data-chip]').forEach(chip => {
    chip.addEventListener('click', () => {
      chip.classList.toggle('active');
      const ta = $('[data-prompt]');
      if (ta && chip.classList.contains('active')) {
        ta.value = (ta.value ? ta.value.trim() + ', ' : '') + chip.textContent.trim();
      }
    });
  });

  /* ---------- сегментные переключатели ---------- */
  $$('[data-seg]').forEach(seg => {
    $$('button', seg).forEach(x => x.setAttribute('aria-pressed', x.classList.contains('active') ? 'true' : 'false'));
    seg.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      $$('button', seg).forEach(x => { x.classList.remove('active'); x.setAttribute('aria-pressed', 'false'); });
      b.classList.add('active');
      b.setAttribute('aria-pressed', 'true');
    });
  });

  /* ---------- плашка-переключатель режима (История / Сообщество) ---------- */
  $$('[data-seg-toggle]').forEach(seg => {
    const opts = $$('.seg-opt', seg);
    seg.addEventListener('click', e => {
      const b = e.target.closest('.seg-opt'); if (!b) return;
      opts.forEach(x => {
        const on = x === b;
        x.classList.toggle('active', on);
        x.setAttribute('aria-selected', on ? 'true' : 'false');
        x.tabIndex = on ? 0 : -1;
      });
    });
  });
  $$('[role="tablist"]').forEach(list => {
    const tabs = $$('[role="tab"],button', list);
    tabs.forEach((tab, i) => { if (!tab.hasAttribute('tabindex')) tab.tabIndex = tab.classList.contains('active') || i === 0 ? 0 : -1; });
    list.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      const current = Math.max(0, tabs.indexOf(document.activeElement));
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 : (current + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      tabs[next]?.focus(); tabs[next]?.click();
    });
  });

  /* ---------- демо-кнопка генерации ---------- */
  $$('[data-generate]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      if (btn.dataset.ready === '1') {
        const result = btn.closest('.ws')?.querySelector('.ws-stage, .studio-canvas') || document.querySelector('.ws-stage, .studio-canvas');
        if (result) { result.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' }); result.classList.add('result-ready'); setTimeout(() => result.classList.remove('result-ready'), 1600); }
        else window.cnToast('Демо-результат готов; подключите API для получения файла');
        return;
      }
      const localScope = btn.closest('.genwin, .ws-panel, .prompt-dock, main');
      const bar = localScope?.querySelector('[data-genbar] i') || $('[data-genbar] i');
      if (!btn.dataset.originalHtml) btn.dataset.originalHtml = btn.innerHTML;
      btn.textContent = 'Генерируем…';
      btn.disabled = true;
      let w = 4;
      if (bar) bar.style.width = w + '%';
      const t = setInterval(() => {
        w = Math.min(100, w + 6);
        if (bar) bar.style.width = w + '%';
        if (w >= 100) {
          clearInterval(t);
          btn.textContent = 'Готово · открыть';
          btn.dataset.ready = '1';
          btn.disabled = false;
          window.cnToast('Демо-генерация завершена без обращения к API');
        }
      }, 140);
    });
  });

  /* ---------- поиск и честные демо-действия ---------- */
  function openSearch() {
    if ($('.cn-search-backdrop')) return;
    const lastFocus = document.activeElement;
    const pages = [
      ['Главная', 'index.html'], ['Создать', 'create.html'], ['Изображения', 'image-studio.html'],
      ['Видео', 'video-studio.html'], ['Аудио', 'audio-studio.html'], ['Cinema Studio', 'cinema-studio.html'],
      ['Marketing Studio', 'marketing-studio.html'], ['AI Influencer', 'ai-influencer.html'],
      ['Канва', 'canvas.html'], ['Тарифы', 'pricing.html'], ['Кабинет', 'dashboard.html'], ['Конфиденциальность', 'privacy.html']
    ];
    const back = document.createElement('div');
    back.className = 'cn-modal-backdrop cn-search-backdrop';
    back.innerHTML = '<div class="cn-modal cn-search" role="dialog" aria-modal="true" aria-label="Поиск по CaretNeuro">' +
      '<div class="cn-search-row"><span class="ico-search" aria-hidden="true"></span><input type="search" placeholder="Страница или инструмент…" aria-label="Поисковый запрос"><button type="button" aria-label="Закрыть">✕</button></div>' +
      '<div class="cn-search-results"></div></div>';
    const input = $('input', back), results = $('.cn-search-results', back);
    const render = () => {
      const q = input.value.trim().toLowerCase();
      const found = pages.filter(([name]) => !q || name.toLowerCase().includes(q));
      results.innerHTML = '';
      found.forEach(([name, href]) => { const a = document.createElement('a'); a.href = href; a.textContent = name; results.appendChild(a); });
      if (!found.length) { const p = document.createElement('p'); p.textContent = 'Ничего не найдено'; results.appendChild(p); }
    };
    const close = () => { back.classList.remove('open'); document.removeEventListener('keydown', onKey); setTimeout(() => back.remove(), 170); if (lastFocus?.focus) lastFocus.focus(); };
    const onKey = e => { if (e.key === 'Escape') close(); else trapModalTab(back, e); };
    input.addEventListener('input', render);
    back.addEventListener('pointerdown', e => { if (e.target === back) close(); });
    $('button', back).addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    document.body.appendChild(back); render(); requestAnimationFrame(() => back.classList.add('open')); setTimeout(() => input.focus(), 30);
  }
  $$('.search-pill').forEach(btn => btn.addEventListener('click', openSearch));
  document.addEventListener('keydown', e => {
    if ((e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) && !/^(input|textarea|select)$/i.test(e.target.tagName)) { e.preventDefault(); openSearch(); }
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Tab' || e.defaultPrevented) return;
    const dialogs = $$('[role="dialog"]').filter(x => x.offsetParent !== null);
    if (dialogs.length) trapModalTab(dialogs[dialogs.length - 1], e);
  });

  $$('.icon-btn').forEach(btn => btn.addEventListener('click', () => window.cnToast((btn.getAttribute('aria-label') || 'Раздел') + ': данных пока нет')));
  const resultActions = $$('.ws-stage .btn:not([data-generate]), .studio-canvas .btn:not([data-generate])');
  resultActions.forEach(btn => btn.addEventListener('click', () => {
    const label = btn.textContent.trim();
    if (/скач/i.test(label)) {
      const blob = new Blob([JSON.stringify({ demo: true, page: location.pathname.split('/').pop(), action: label, createdAt: new Date().toISOString() }, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob), a = document.createElement('a');
      a.href = url; a.download = 'caretneuro-demo-result.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      window.cnToast('Скачан демо-манифест; медиа появится после подключения API');
    } else window.cnToast(label.replace(/^[^\p{L}\p{N}]+/u, '') + ': требуется подключение API генерации');
  }));

  $$('[data-audio-tab]').forEach(btn => btn.addEventListener('click', () => {
    $$('[data-audio-tab]').forEach(x => { const on = x === btn; x.classList.toggle('active', on); x.setAttribute('aria-pressed', on ? 'true' : 'false'); });
    window.cnToast(btn.dataset.audioTab === 'favorites' ? 'Избранных пресетов пока нет' : 'Показаны все пресеты');
  }));
  $$('[data-audio-new]').forEach(btn => btn.addEventListener('click', () => {
    const ta = $('.audio-dock .da-mid p'); if (ta) ta.textContent = 'Новый проект · опишите текст для озвучки после подключения редактора';
    window.cnToast('Создан новый демо-проект');
  }));
  $('.vp-play')?.addEventListener('click', e => {
    const btn = e.currentTarget, playing = btn.dataset.playing === '1';
    btn.dataset.playing = playing ? '0' : '1'; btn.textContent = playing ? '▶' : '❚❚';
    btn.setAttribute('aria-label', playing ? 'Прослушать' : 'Остановить');
    window.cnToast(playing ? 'Прослушивание остановлено' : 'Демо-прослушивание пресета');
    if (!playing) setTimeout(() => { if (btn.dataset.playing === '1') { btn.dataset.playing = '0'; btn.textContent = '▶'; btn.setAttribute('aria-label', 'Прослушать'); } }, 2200);
  });

  /* ---------- cookie ---------- */
  const cookie = $('[data-cookie]');
  if (cookie) {
    try { if (!localStorage.getItem('cn_cookie')) setTimeout(() => cookie.classList.add('show'), 1200); }
    catch (e) { setTimeout(() => cookie.classList.add('show'), 1200); }
    const close = (v) => { try { localStorage.setItem('cn_cookie', v); } catch (e) {} cookie.classList.remove('show'); };
    $('[data-cookie-accept]', cookie)?.addEventListener('click', () => close('accepted'));
    $('[data-cookie-decline]', cookie)?.addEventListener('click', () => close('declined'));
  }

  /* ---------- КАТАЛОГ НЕЙРОСЕТЕЙ (единый источник правды) ---------- */
  const CN_MODELS = {
    image: { head: 'Генерация картинок', href: 'image-studio.html', items: [
      { n: 'GPT Image 2', i: 'openai', d: '4K-картинки с идеальным текстом' },
      { n: 'Recraft V4.1', i: 'recraft', d: 'Дизайн, логотипы и SVG-векторы' },
      { n: 'Recraft V4.1 Utility', i: 'recraft', d: 'Векторы и ассеты для интерфейсов' },
      { n: 'Z-Image', i: 'qwen', d: 'Лёгкая модель с чётким текстом' },
      { n: 'Kling 01', i: 'kling', d: 'Стиль и реализм от Kling' },
      { n: 'Nano Banana 2', i: 'nanobanana', d: 'Быстрый реализм и точные правки' },
      { n: 'Nano Banana Pro', i: 'nanobanana', d: '2K/4K, сильный текст, точные правки' },
      { n: 'Seedream 4.5', i: 'bytedance', d: 'Чёткие 2K/4K с сильным текстом' },
      { n: 'Seedream 5.0 Lite', i: 'bytedance', d: 'Быстрые 2K/3K с хорошим текстом' },
      { n: 'GPT Image 1.5', i: 'openai', d: 'Качество и точность по промпту' },
      { n: 'Grok Imagine', i: 'grok', d: 'Креативные картинки и мемы' },
      { n: 'FLUX.2', i: 'flux', d: 'Фотореализм, точные правки и стиль' },
      { n: 'FLUX.2 Pro', i: 'flux', d: 'Максимум качества и детализации' },
      { n: 'FLUX.2 Flex', i: 'flux', d: 'Гибкий баланс качества и скорости' },
      { n: 'FLUX.2 MAX', i: 'flux', d: 'Топ-детализация и точность по промпту' },
      { n: 'WAN 2.2', i: 'qwen', d: 'Картинки 1080p с правками' },
      { n: 'Topaz', i: 'topazlabs', d: 'Апскейл и улучшение детализации' },
    ], best: ['GPT Image 2', 'Nano Banana Pro', 'Nano Banana 2', 'Recraft V4.1', 'Seedream 4.5'],
      top: ['GPT Image 2', 'Nano Banana Pro', 'Nano Banana 2', 'Recraft V4.1', 'Seedream 4.5', 'FLUX.2', 'Z-Image'] },
    video: { head: 'Генерация видео', href: 'video-studio.html', items: [
      { n: 'Seedance 2.0', i: 'bytedance', d: 'Реализм, плавная камера, референсы' },
      { n: 'Kling 3.0', i: 'kling', d: 'Реалистичная анимация и кино-камера' },
      { n: 'Kling 3.0 Turbo', i: 'kling', d: 'Быстрое видео без потери плавности' },
      { n: 'Kling O1 Edit', i: 'kling', d: 'Правки видео по промпту' },
      { n: 'Sora 2', i: 'sora', d: 'Кино-сцены, движение и звук' },
      { n: 'Google Veo 3.1 Lite', i: 'google', d: 'Бюджетное видео со звуком' },
      { n: 'Google Veo 3.1', i: 'google', d: 'Топ-видео со звуком и 4K' },
      { n: 'Grok Imagine 1.5', i: 'grok', d: 'Image-to-video 720p со звуком' },
      { n: 'Wan 2.7', i: 'qwen', d: 'Видео 1080p со звуком и правками' },
      { n: 'Minimax Hailuo 2.3', i: 'minimax', d: 'Выразительное кино-видео с эмоциями' },
      { n: 'Seedance 1.5 Pro', i: 'bytedance', d: 'Качество, плавность, стабильные герои' },
    ],
      top: ['Seedance 2.0', 'Seedance 2.0 Fast', 'Kling 3.0', 'Kling 3.0 Turbo', 'Kling 3.0 Motion Control', 'HappyHorse', 'Grok Imagine', 'Grok Imagine 1.5', 'Google Veo 3.1 Lite', 'Wan 2.7'],
      families: [
        { n: 'Minimax Hailuo', i: 'minimax', versions: ['Minimax Hailuo 2.3 Fast', 'Minimax Hailuo 2.3', 'Minimax Hailuo 02 Fast', 'Minimax Hailuo 02'] },
        { n: 'Kling', i: 'kling', versions: ['Kling 3.0', 'Kling 3.0 Turbo', 'Kling 2.6', 'Kling O1 Video', 'Kling O1 Video Edit', 'Kling Motion Control', 'Kling 3.0 Motion Control', 'Kling 2.5 Turbo', 'Kling 2.1', 'Kling 2.1 Master'] },
        { n: 'OpenAI Sora 2', i: 'sora', versions: ['Sora 2', 'Sora 2 Pro'] },
        { n: 'Google Veo', i: 'google', versions: ['Google Veo 3.1 Lite', 'Google Veo 3.1 Fast', 'Google Veo 3.1', 'Google Veo 3 Fast', 'Google Veo 3'] },
        { n: 'Wan', i: 'qwen', versions: ['Wan 2.7', 'Wan 2.6', 'Wan 2.5', 'Wan 2.5 Fast', 'Wan 2.2', 'Wan 2.2 Fast'] },
        { n: 'Seedance', i: 'bytedance', versions: ['Seedance 2.0 Fast', 'Seedance 2.0', 'Seedance 1.5 Pro', 'Seedance Pro', 'Seedance Pro Fast'] },
        { n: 'Grok Imagine', i: 'grok', versions: ['Grok Imagine', 'Grok Imagine Pro', 'Grok Imagine Edit'] },
        { n: 'HappyHorse', i: 'happyhorse', versions: [] }
      ] },
    audio: { head: 'Генерация звука', href: 'audio-studio.html', items: [
      { n: 'Eleven V3', i: 'elevenlabs', d: 'Реалистичная озвучка с эмоциями' },
      { n: 'MiniMax Speech 2.8 HD', i: 'minimax', d: 'Студийный звук и клон голоса' },
      { n: 'Seed Speech', i: 'bytedance', d: 'Озвучка, клон голоса, мультиязык' },
    ] },
  };
  const MODEL_ICONS = 'assets/model-icons/';
  // поиск иконки модели по её названию (используется и на холсте)
  CN_MODELS.iconFor = function (name) {
    for (const cat in CN_MODELS) {
      const g = CN_MODELS[cat]; if (!g || !g.items) continue;
      const m = g.items.find(x => x.n === name);
      if (m && m.i) return MODEL_ICONS + m.i + '.svg';
      const fam = (g.families || []).filter(x => name === x.n || name.indexOf(x.n + ' ') === 0).sort((a, b) => b.n.length - a.n.length)[0];
      if (fam?.i) return MODEL_ICONS + fam.i + '.svg';
    }
    return '';
  };
  window.CN_MODELS = CN_MODELS;

  // рендер выпадающего меню моделей в топ-баре (иконка + название ярко + описание полупрозрачным снизу)
  const escHtml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const escAttr = escHtml;
  const maskStyle = path => '-webkit-mask-image:url(' + path + ');mask-image:url(' + path + ')';
  const modelIcon = i => i
    ? '<span class="model-ic"><i style="' + maskStyle(MODEL_ICONS + i + '.svg') + '"></i></span>'
    : '<span class="model-ic model-ic--empty"></span>';
  // публичный помощник для разметки иконки модели по имени (для холста и др.)
  CN_MODELS.iconHTML = function (name, extraClass) {
    const path = CN_MODELS.iconFor(name);
    return '<span class="model-ic' + (extraClass ? ' ' + extraClass : '') + '">' +
      (path ? '<i style="' + maskStyle(path) + '"></i>' : '') + '</span>';
  };
  function iconKeyFor(data, name) {
    let bestLen = -1, key = '';
    (data.families || []).forEach(f => { if ((name === f.n || name.indexOf(f.n + ' ') === 0) && f.n.length > bestLen) { bestLen = f.n.length; key = f.i || ''; } });
    if (bestLen < 0) { const m = (data.items || []).find(x => x.n === name); if (m) key = m.i; }
    return key;
  }
  function navIcon(name, key) {
    if (key) return '<span class="mp-ic"><i style="' + maskStyle(MODEL_ICONS + key + '.svg') + '"></i></span>';
    return '<span class="mp-ic mp-ic-ph">' + escHtml((name.charAt(0) || '?').toUpperCase()) + '</span>';
  }
  function megaItem(href, name, key) {
    return '<a class="dropm-item" href="' + escAttr(href) + '">' + navIcon(name, key) +
      '<span class="mp-label">' + escHtml(name) + '</span></a>';
  }
  function renderModelDrop(drop, cat) {
    const data = CN_MODELS[cat]; if (!data) return;
    const href = n => data.href + '#model=' + encodeURIComponent(n);
    if (!data.families && !data.top) {
      let html = '<p class="drop-head">' + escHtml(data.head) + '</p>';
      data.items.forEach(m => {
        html += '<a class="drop-item drop-model" href="' + escAttr(href(m.n)) + '">' +
          modelIcon(m.i) +
          '<span class="dm-text"><b>' + escHtml(m.n) + '</b><small>' + escHtml(m.d) + '</small></span></a>';
      });
      drop.innerHTML = html; drop.classList.remove('drop--mega'); return;
    }
    if (!data.families) {
      drop.classList.remove('drop--mega');
      const topFlat = (data.top || []).map(n => megaItem(href(n), n, iconKeyFor(data, n))).join('');
      const allFlat = (data.items || []).map(m => megaItem(href(m.n), m.n, m.i)).join('');
      drop.innerHTML =
        '<p class="drop-head">Топ нейросети</p><div class="megasec">' + topFlat + '</div>' +
        '<p class="drop-head">Все модели</p><div class="megasec">' + allFlat + '</div>';
      return;
    }
    const topHtml = (data.top || []).map(n => megaItem(href(n), n, iconKeyFor(data, n))).join('');
    const famHtml = data.families.map((f, idx) => {
      if (f.versions.length >= 2) {
        return '<button type="button" class="dropm-item" data-fam="' + idx + '">' + navIcon(f.n, f.i) +
          '<span class="mp-label">' + escHtml(f.n) + '</span><span class="mp-arrow">›</span></button>';
      }
      const only = f.versions.length === 1 ? f.versions[0] : f.n;
      return megaItem(href(only), f.n, f.i);
    }).join('');
    drop.classList.add('drop--mega');
    drop.innerHTML =
      '<div class="megacol megacol-list">' +
        '<p class="drop-head">Топ нейросети</p><div class="megasec megasec-top">' + topHtml + '</div>' +
        '<p class="drop-head">Все модели</p><div class="megasec megasec-fams">' + famHtml + '</div>' +
      '</div>' +
      '<div class="megacol megacol-ver"></div>';
    const verCol = drop.querySelector('.megacol-ver');
    const hideVer = () => {
      drop.classList.remove('show-ver');
      drop.querySelectorAll('.megasec-fams .dropm-item').forEach(x => x.classList.remove('hovered'));
    };
    const showVer = (f, btn) => {
      drop.querySelectorAll('.megasec-fams .dropm-item').forEach(x => x.classList.remove('hovered'));
      btn.classList.add('hovered');
      verCol.innerHTML = '<div class="dropm-ver-h">' + navIcon(f.n, f.i) + '<b>' + escHtml(f.n) + '</b></div>' +
        f.versions.map(v => '<a class="dropm-ver-item" href="' + escAttr(href(v)) + '">' + escHtml(v) + '</a>').join('');
      drop.classList.add('show-ver');
      // выравниваем верх плавающего окна по наведённому пункту
      const dr = drop.getBoundingClientRect(), br = btn.getBoundingClientRect();
      verCol.style.top = Math.max(0, br.top - dr.top) + 'px';
    };
    drop.querySelectorAll('.megasec-fams [data-fam]').forEach(btn => {
      const f = data.families[+btn.dataset.fam];
      btn.addEventListener('mouseenter', () => showVer(f, btn));
    });
    drop.querySelectorAll('.megasec-top .dropm-item, .megasec-fams a.dropm-item').forEach(a => a.addEventListener('mouseenter', hideVer));
    drop.addEventListener('mouseleave', hideVer);
  }
  $$('.appnav-item.has-drop').forEach(item => {
    const label = (item.querySelector('.appnav-link')?.textContent || '').toLowerCase();
    const cat = label.indexOf('image') > -1 ? 'image'
      : label.indexOf('video') > -1 ? 'video'
      : label.indexOf('audio') > -1 ? 'audio' : null;
    const drop = item.querySelector('.drop');
    if (cat && drop) renderModelDrop(drop, cat);
  });

  // <select data-models[="image,video,audio"] data-auto="1"> — список моделей из каталога
  $$('select[data-models]').forEach(sel => {
    const cats = (sel.dataset.models || 'image,video,audio').split(',').map(s => s.trim()).filter(Boolean);
    let html = sel.dataset.auto === '1' ? '<option>Авто (подберём модель сами)</option>' : '';
    cats.forEach(cat => {
      const d = CN_MODELS[cat]; if (!d) return;
      html += '<optgroup label="' + escAttr(d.head) + '">';
      d.items.forEach(m => { html += '<option>' + escHtml(m.n) + '</option>'; });
      html += '</optgroup>';
    });
    sel.innerHTML = html;
  });

  /* ---------- дропдауны топ-бара (клик/тач + hover на десктопе) ---------- */
  $$('[data-drop] > .appnav-link').forEach(btn => {
    btn.addEventListener('click', e => {
      // ссылка-категория (Image/Video/Audio) с href — переходим на студию,
      // меню моделей открывается по наведению. Тогглим только кнопки без перехода.
      if (btn.tagName === 'A' && btn.getAttribute('href')) return;
      e.preventDefault(); e.stopPropagation();
      const item = btn.closest('[data-drop]');
      const open = item.classList.contains('open');
      $$('[data-drop].open').forEach(i => i.classList.remove('open'));
      if (!open) item.classList.add('open');
    });
  });
  document.addEventListener('click', () => $$('[data-drop].open').forEach(i => i.classList.remove('open')));

  /* ---------- таймер акции ---------- */
  $$('[data-countdown]').forEach((el, idx) => {
    const secs = parseInt(el.dataset.countdown) || 7200;
    const key = 'cn_countdown_end:' + location.pathname + ':' + idx;
    let end = 0;
    try { end = parseInt(localStorage.getItem(key), 10) || 0; } catch (e) {}
    if (!end) { end = Date.now() + secs * 1000; try { localStorage.setItem(key, String(end)); } catch (e) {} }
    const put = (k, v) => { const n = el.querySelector('[data-cd="' + k + '"]'); if (n) n.textContent = String(v).padStart(2, '0'); };
    const tick = () => {
      let s = Math.max(0, Math.floor((end - Date.now()) / 1000));
      put('h', Math.floor(s / 3600)); put('m', Math.floor((s % 3600) / 60)); put('s', s % 60);
    };
    tick(); setInterval(tick, 1000);
  });

  /* ---------- горизонтальный скролл «витрины» колесом ---------- */
  $$('.featured').forEach(row => {
    row.addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { row.scrollLeft += e.deltaY; e.preventDefault(); }
    }, { passive: false });
  });

  /* ---------- аудио: генерация полос эквалайзера ---------- */
  $$('[data-wave]').forEach(w => {
    const n = parseInt(w.dataset.wave) || 48;
    for (let i = 0; i < n; i++) {
      const b = document.createElement('i');
      b.style.height = (10 + Math.round(Math.abs(Math.sin(i * 0.55)) * 76 + Math.random() * 22)) + '%';
      w.appendChild(b);
    }
  });

  /* ---------- кноб режимов (аудио) ---------- */
  $$('[data-knob]').forEach(k => {
    const dial = $('.knob-dial', k);
    const opts = $$('.knob-opt', k);
    opts.forEach((o, i) => o.addEventListener('click', () => {
      opts.forEach(x => x.classList.remove('active'));
      o.classList.add('active');
      if (dial) dial.style.transform = 'rotate(' + (i * 42 - 42) + 'deg)';
    }));
  });

  /* ---------- счётчик количества (промт-док картинок) ---------- */
  $$('[data-count-ctl]').forEach(c => {
    const out = $('[data-count-val]', c);
    c.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      let v = parseInt(out.textContent) || 1;
      v = Math.max(1, Math.min(4, v + (b.dataset.dir === 'up' ? 1 : -1)));
      out.textContent = v;
    }));
  });

  /* ---------- год в футере ---------- */
  $$('[data-year-now]').forEach(el => el.textContent = new Date().getFullYear());

  /* ---------- кастомное окно подтверждения (вместо системного confirm) ---------- */
  window.cnConfirm = function (opts) {
    opts = opts || {};
    const title = opts.title || 'Подтвердите действие';
    const message = opts.message || '';
    const okText = opts.okText || 'OK';
    const cancelText = opts.cancelText || 'Отмена';
    const danger = opts.danger !== false;   // по умолчанию — опасное действие (красная кнопка)
    return new Promise(resolve => {
      const lastFocus = document.activeElement;
      const titleId = 'cn-modal-title-' + Math.random().toString(36).slice(2, 8);
      const back = document.createElement('div');
      back.className = 'cn-modal-backdrop';
      back.innerHTML =
        '<div class="cn-modal" role="dialog" aria-modal="true" aria-labelledby="' + titleId + '">' +
          '<h3 id="' + titleId + '"></h3>' + (message ? '<p></p>' : '') +
          '<div class="cn-modal-actions">' +
            '<button class="cn-btn cn-btn--ghost" data-no></button>' +
            '<button class="cn-btn ' + (danger ? 'cn-btn--danger' : 'cn-btn--grad') + '" data-yes></button>' +
          '</div>' +
        '</div>';
      back.querySelector('h3').textContent = title;
      if (message) back.querySelector('p').textContent = message;
      back.querySelector('[data-no]').textContent = cancelText;
      back.querySelector('[data-yes]').textContent = okText;
      document.body.appendChild(back);
      requestAnimationFrame(() => back.classList.add('open'));
      const done = val => {
        back.classList.remove('open');
        setTimeout(() => back.remove(), 170);
        document.removeEventListener('keydown', onKey);
        if (lastFocus && lastFocus.focus) lastFocus.focus();
        resolve(val);
      };
      const onKey = e => { if (e.key === 'Escape') done(false); else if (e.key === 'Enter') done(true); else trapModalTab(back, e); };
      back.addEventListener('pointerdown', e => { if (e.target === back) done(false); });
      back.querySelector('[data-no]').addEventListener('click', () => done(false));
      back.querySelector('[data-yes]').addEventListener('click', () => done(true));
      document.addEventListener('keydown', onKey);
      setTimeout(() => back.querySelector('[data-yes]').focus(), 30);
    });
  };

  /* ---------- галерея холстов (canvas.html) ---------- */
  const cvGrid = $('[data-cv-grid]');
  if (cvGrid && window.CanvasStore) {
    const store = window.CanvasStore;

    const relTime = ts => {
      const s = Math.max(1, Math.round((Date.now() - ts) / 1000));
      if (s < 60) return 'только что';
      const m = Math.round(s / 60); if (m < 60) return m + ' мин назад';
      const h = Math.round(m / 60); if (h < 24) return h + ' ч назад';
      const d = Math.round(h / 24); if (d === 1) return 'вчера';
      if (d < 7) return d + ' дн назад';
      const w = Math.round(d / 7); return w === 1 ? 'неделю назад' : w + ' нед назад';
    };
    const nodeWord = n => {
      const a = Math.abs(n) % 100, b = a % 10;
      if (a > 10 && a < 20) return 'нод';
      if (b === 1) return 'нода'; if (b >= 2 && b <= 4) return 'ноды'; return 'нод';
    };

    function cardEl(c) {
      const a = document.createElement('a');
      a.className = 'cv-card';
      a.href = 'canvas-board.html#id=' + encodeURIComponent(c.id);
      a.innerHTML =
        '<button class="cv-menu" type="button" aria-label="Удалить холст" title="Удалить">🗑</button>' +
        '<div class="cv-thumb"><span class="blob"></span>' +
          '<svg class="cv-wire" aria-hidden="true"><path d="M86 55 C 120 55, 110 42, 134 39" fill="none" stroke="url(#lg)" stroke-width="2"/><path d="M134 60 C 150 60, 150 90, 133 98" fill="none" stroke="url(#lg)" stroke-width="2"/></svg>' +
          '<span class="cvn cvn-1"></span><span class="cvn cvn-2"></span><span class="cvn cvn-3"></span>' +
        '</div>' +
        '<div class="cv-foot"><div><b></b><small>изменён ' + relTime(c.updatedAt || Date.now()) + '</small></div>' +
          '<span class="cv-badge">' + (c.nodes || 0) + ' ' + nodeWord(c.nodes || 0) + '</span></div>';
      a.querySelector('b').textContent = c.title || 'Без названия';
      a.querySelector('.cv-menu').addEventListener('click', async e => {
        e.preventDefault(); e.stopPropagation();
        const ok = await window.cnConfirm({
          title: 'Удалить холст?',
          message: '«' + (c.title || 'Без названия') + '» будет удалён без возможности восстановления.',
          okText: 'Удалить', cancelText: 'Отмена'
        });
        if (ok) { store.remove(c.id); render(); }
      });
      return a;
    }

    function render() {
      cvGrid.querySelectorAll('.cv-card').forEach(n => n.remove());
      store.list().forEach(c => cvGrid.appendChild(cardEl(c)));
    }

    // «Новый холст» — создаём запись и открываем доску
    const newBtn = $('[data-cv-new]');
    if (newBtn) newBtn.addEventListener('click', e => {
      e.preventDefault();
      const id = store.create();
      location.href = 'canvas-board.html#id=' + encodeURIComponent(id);
    });

    render();
  }

  /* ---------- студия изображений: «+» (загрузка), выбор модели, библиотека ---------- */
  const promptDock = $('.prompt-dock');
  if (promptDock && window.CN_MODELS) {
    const plusBtn = $('.dock-plus', promptDock);
    const modelPill = $('.dock-pill', promptDock);   // первая пилюля — модель
    const paramsWrap = $('[data-dock-params]', promptDock);

    /* параметры под каждую модель изображений
       (иконки — временные плейсхолдеры, заменим на нормальные позже) */
    const aspectRatios = ['Auto', '1:1', '3:2', '2:3', '16:9', '9:16', '4:3', '3:4', '21:9'];
    const aspect = () => ({ kind: 'aspect', opts: aspectRatios.slice(), val: '1:1' });
    const IMG_PARAMS = {
      'GPT Image 2':       [ { svg: 'crystal', opts: ['Low', 'Medium', 'High'] }, { svg: 'crystal', opts: ['1K', '2K', '4K'] }, aspect() ],
      'Seedream 4.5':      [ { svg: 'crystal', opts: ['2K', '4K'] }, aspect() ],
      'Seedream 5.0 Lite': [ { svg: 'crystal', opts: ['2K', '4K'] }, aspect() ],
      'Nano Banana Pro':   [ { svg: 'crystal', opts: ['1K', '2K', '4K'] }, aspect() ],
      'Nano Banana 2':     [ { svg: 'crystal', opts: ['1K', '2K', '4K'] }, aspect() ],
      'Recraft V4.1':         [ { ic: '⬡', type: 'toggle', label: 'Vector', on: false, tip: 'Выдаёт редактируемый вектор (SVG) вместо фото. Остаётся чётким при любом размере — отлично подходит для логотипов, иконок и иллюстраций.' }, { svg: 'crystal', opts: ['Standart', 'Pro'] }, aspect() ],
      'Recraft V4.1 Utility': [ { ic: '⬡', type: 'toggle', label: 'Vector', on: false, tip: 'Выдаёт редактируемый вектор (SVG) вместо фото. Остаётся чётким при любом размере — отлично подходит для логотипов, иконок и иллюстраций.' }, { svg: 'crystal', opts: ['Standart', 'Pro'] }, aspect() ],
      'Z-Image':              [ aspect() ],
      'Kling 01':             [ { svg: 'crystal', opts: ['1K', '2K'] }, aspect() ],
      'GPT Image 1.5':        [ { svg: 'crystal', opts: ['Low', 'Medium', 'High'] }, aspect() ],
      'Grok Imagine':         [ { svg: 'crystal', opts: ['Standart', 'Quality'] }, { svg: 'crystal', opts: ['1K', '2K'] }, aspect() ],
      'FLUX.2':               [ { svg: 'crystal', opts: ['1K', '2K'] }, aspect() ],
      'FLUX.2 Pro':           [ { svg: 'crystal', opts: ['1K', '2K'] }, aspect() ],
      'FLUX.2 Flex':          [ { svg: 'crystal', opts: ['1K', '2K'] }, aspect() ],
      'FLUX.2 MAX':           [ { svg: 'crystal', opts: ['1K', '2K'] }, aspect() ],
      'WAN 2.2':              [ aspect() ],
      'Topaz':                [ aspect() ],
    };

    const cnToast = window.cnToast;

    // скрытый input — загрузка с устройства (системное окно Windows)
    const fileInput = document.createElement('input');
    fileInput.type = 'file'; fileInput.accept = 'image/*'; fileInput.multiple = true; fileInput.style.display = 'none';
    document.body.appendChild(fileInput);
    const attachments = document.createElement('div');
    attachments.className = 'dock-attachments'; attachments.hidden = true;
    $('.dock-top', promptDock)?.insertAdjacentElement('afterend', attachments);
    const attachmentUrls = new Set();
    const addAttachment = file => {
      if (!file.type.startsWith('image/')) { cnToast('Можно прикреплять только изображения'); return; }
      if (file.size > 15 * 1024 * 1024) { cnToast('Файл больше 15 МБ'); return; }
      if (attachments.children.length >= 4) { cnToast('Можно прикрепить не более 4 изображений'); return; }
      const url = URL.createObjectURL(file); attachmentUrls.add(url);
      const chip = document.createElement('span'); chip.className = 'dock-attachment';
      const img = document.createElement('img'); img.src = url; img.alt = '';
      const name = document.createElement('span'); name.textContent = file.name;
      const remove = document.createElement('button'); remove.type = 'button'; remove.textContent = '✕'; remove.setAttribute('aria-label', 'Убрать ' + file.name);
      remove.addEventListener('click', () => { URL.revokeObjectURL(url); attachmentUrls.delete(url); chip.remove(); attachments.hidden = !attachments.children.length; });
      chip.append(img, name, remove); attachments.appendChild(chip); attachments.hidden = false;
    };
    fileInput.addEventListener('change', () => {
      [...fileInput.files].forEach(addAttachment);
      const n = fileInput.files.length;
      if (n) cnToast(n === 1 ? 'Изображение прикреплено' : 'Прикреплено изображений: ' + Math.min(n, 4));
      fileInput.value = '';
    });
    addEventListener('beforeunload', () => attachmentUrls.forEach(url => URL.revokeObjectURL(url)));

    // плавающее меню над доком
    let pop = null;
    const closePop = () => { if (pop) { const m = pop; pop = null; m.classList.remove('open'); setTimeout(() => m.remove(), 150); } };
    function openPop(menu, anchor) {
      closePop();
      menu.style.visibility = 'hidden';
      document.body.appendChild(menu);
      const r = anchor.getBoundingClientRect();
      const mr = menu.getBoundingClientRect();
      const left = Math.max(12, Math.min(r.left, innerWidth - mr.width - 12));
      let top = r.top - mr.height - 8;            // открываем вверх
      if (top < 12) top = r.bottom + 8;           // если не влезает — вниз
      menu.style.left = left + 'px'; menu.style.top = top + 'px'; menu.style.visibility = '';
      void menu.offsetWidth; menu.classList.add('open'); pop = menu;
    }
    document.addEventListener('pointerdown', e => {
      if (pop && !e.target.closest('.pop') && !e.target.closest('.dock-plus') && !(modelPill && modelPill.contains(e.target))) closePop();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closePop(); });

    // иконка-форма для Aspect Ratio: рамка с пропорцией формата (или «кроп-уголки» для Auto)
    const f2 = n => Math.round(n * 100) / 100;
    function ratioSvg(value) {
      if (value === 'Auto') {
        return '<svg class="ar-svg" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
          '<path d="M5 8.5V6.8C5 5.8 5.8 5 6.8 5H8.5 M15.5 5H17.2C18.2 5 19 5.8 19 6.8V8.5 ' +
          'M19 15.5V17.2C19 18.2 18.2 19 17.2 19H15.5 M8.5 19H6.8C5.8 19 5 18.2 5 17.2V15.5" ' +
          'stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>';
      }
      const parts = value.split(':').map(Number);
      const w = parts[0] || 1, h = parts[1] || 1;
      const max = 16;
      let rw, rh;
      if (w >= h) { rw = max; rh = max * h / w; } else { rh = max; rw = max * w / h; }
      const x = (24 - rw) / 2, y = (24 - rh) / 2;
      const rx = Math.min(3, Math.min(rw, rh) / 3.2);
      return '<svg class="ar-svg" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">' +
        '<rect x="' + f2(x) + '" y="' + f2(y) + '" width="' + f2(rw) + '" height="' + f2(rh) +
        '" rx="' + f2(rx) + '" stroke="currentColor" stroke-width="1.7"/></svg>';
    }

    // иконка параметра: форма формата (aspect) / svg-маска (assets/icons/…) / юникод-символ
    const PARAM_ICONS = 'assets/icons/';
    const paramIcon = p => {
      if (p.kind === 'aspect') return '<span class="ic ic--ar">' + ratioSvg(p.val) + '</span>';
      if (p.svg) return '<span class="ic ic--svg"><i style="' + maskStyle(PARAM_ICONS + p.svg + '.svg') + '"></i></span>';
      return '<span class="ic">' + p.ic + '</span>';
    };

    // рендер пилюль-параметров под выбранную модель
    function renderParams(modelName) {
      if (!paramsWrap) return;
      const list = IMG_PARAMS[modelName] || [];
      paramsWrap.innerHTML = '';
      list.forEach((p, i) => {
        const b = document.createElement('button');
        b.className = 'dock-pill';
        if (p.type === 'toggle') {
          b.classList.add('dock-pill--switch');
          b.classList.toggle('on', !!p.on);
          b.innerHTML = paramIcon(p) + escHtml(p.label) +
            '<span class="pill-sw" aria-hidden="true"></span>' +
            (p.tip ? '<span class="pill-info" tabindex="0" role="button" aria-label="Подробнее"><i class="pill-info-ic"></i>' +
              '<span class="pill-tip" role="tooltip">' + escHtml(p.tip) + '</span></span>' : '');
          b.setAttribute('aria-pressed', p.on ? 'true' : 'false');
          b.addEventListener('click', e => {
            // клик по значку «i» не переключает тумблер
            if (e.target.closest('.pill-info')) { e.stopPropagation(); return; }
            e.stopPropagation();
            p.on = !p.on;
            b.classList.toggle('on', p.on);
            b.setAttribute('aria-pressed', p.on ? 'true' : 'false');
          });
        } else {
          if (p.val === undefined) p.val = p.opts[0];
          const fill = () => { b.innerHTML = paramIcon(p) + escHtml(p.val); };
          fill();
          b.addEventListener('click', e => {
            e.stopPropagation();
            if (pop && pop.dataset.kind === 'param' && pop.dataset.idx === String(i)) { closePop(); return; }
            const m = document.createElement('div'); m.className = 'pop pop-params';
            m.dataset.kind = 'param'; m.dataset.idx = String(i);
            const pick = o => { p.val = o; fill(); closePop(); };
            if (p.kind === 'aspect') {
              m.classList.add('pop-aspect');
              const h = document.createElement('p'); h.className = 'pop-title'; h.textContent = 'Aspect ratio';
              m.appendChild(h);
              p.opts.forEach(o => {
                const ob = document.createElement('button');
                ob.className = 'pop-item pop-ar' + (o === p.val ? ' active' : '');
                ob.innerHTML = '<span class="ar-ic">' + ratioSvg(o) + '</span><span class="ar-label">' +
                  escHtml(o) + '</span>';
                ob.addEventListener('click', () => pick(o));
                m.appendChild(ob);
              });
            } else {
              p.opts.forEach(o => {
                const ob = document.createElement('button');
                ob.className = 'pop-item' + (o === p.val ? ' active' : '');
                ob.textContent = o;
                ob.addEventListener('click', () => pick(o));
                m.appendChild(ob);
              });
            }
            openPop(m, b);
          });
        }
        paramsWrap.appendChild(b);
      });
    }

    // «+» → меню загрузки
    if (plusBtn) plusBtn.addEventListener('click', e => {
      e.stopPropagation();
      if (pop && pop.dataset.kind === 'plus') { closePop(); return; }
      const m = document.createElement('div'); m.className = 'pop'; m.dataset.kind = 'plus';
      m.innerHTML =
        '<button class="pop-item" data-act="device"><span class="pop-ic"><i style="' + maskStyle('assets/icons/upload-device.svg') + '"></i></span>Загрузить с устройства</button>' +
        '<button class="pop-item" data-act="library"><span class="pop-ic"><i style="' + maskStyle('assets/icons/upload-library.svg') + '"></i></span>Загрузить из библиотеки</button>';
      m.querySelector('[data-act="device"]').addEventListener('click', () => { closePop(); openUploadAgreement(() => fileInput.click()); });
      m.querySelector('[data-act="library"]').addEventListener('click', () => { closePop(); openLibrary(); });
      openPop(m, plusBtn);
    });

    // текущее имя модели из пилюли (без хвостового « ›»)
    const currentModel = () => (modelPill ? modelPill.textContent.replace(/\s*›\s*$/, '').trim() : '');

    // применить модель к доку: пилюля, параметры, заголовок hero
    function applyModel(model) {
      modelPill.innerHTML = CN_MODELS.iconHTML(model.n, 'model-ic--sm') + escHtml(model.n) + ' ›';
      renderParams(model.n);
      const hero = $('.imgstudio h1 .grad-text');
      if (hero) hero.textContent = model.n;
    }
    // запомнить выбранную модель: hash (переживает F5) + localStorage (запасной вариант)
    function rememberModel(name) {
      try { localStorage.setItem('cn_image_model', name); } catch (e) {}
      try { history.replaceState(null, '', '#model=' + encodeURIComponent(name)); } catch (e) {}
    }
    // выбор модели пользователем → применяем + запоминаем + тост
    function selectModel(model) {
      applyModel(model);
      rememberModel(model.n);
      closePop(); cnToast('Модель: ' + model.n);
    }

    // сборка меню моделей: секции «Лучшие» и «Все модели»
    function buildModelMenu() {
      const m = document.createElement('div'); m.className = 'pop pop-models'; m.dataset.kind = 'model';
      const all = CN_MODELS.image.items;
      const bestNames = CN_MODELS.image.best || [];
      const bestItems = bestNames.map(n => all.find(x => x.n === n)).filter(Boolean);
      const restItems = all.filter(x => !bestNames.includes(x.n));
      const cur = currentModel();

      const head = (label, cls) => {
        const h = document.createElement('p');
        h.className = 'pop-group-head' + (cls ? ' ' + cls : '');
        h.innerHTML = label;
        m.appendChild(h);
      };
      const item = model => {
        const b = document.createElement('button');
        b.className = 'pop-item pop-model' + (model.n === cur ? ' active' : '');
        b.innerHTML = modelIcon(model.i) +
          '<span class="pm-text"><b>' + escHtml(model.n) + '</b><small>' + escHtml(model.d) + '</small></span>';
        b.addEventListener('click', () => selectModel(model));
        m.appendChild(b);
      };

      head('<span class="gh-ic">✦</span>Лучшие', 'pop-group-head--best');
      bestItems.forEach(item);
      if (restItems.length) {
        const sep = document.createElement('div'); sep.className = 'pop-group-sep'; m.appendChild(sep);
        head('Все модели');
        restItems.forEach(item);
      }
      return m;
    }

    // клик по названию модели → список моделей картинок (вверх)
    if (modelPill) modelPill.addEventListener('click', e => {
      e.stopPropagation();
      if (pop && pop.dataset.kind === 'model') { closePop(); return; }
      openPop(buildModelMenu(), modelPill);
    });

    // стартовая модель: #model=… (бар) → ?model=… → запомненная (localStorage) → по умолчанию
    let savedModel = null;
    try { savedModel = localStorage.getItem('cn_image_model'); } catch (e) {}
    const wantedModel = new URLSearchParams(location.hash.replace(/^#/, '')).get('model') ||
      new URLSearchParams(location.search).get('model') ||
      savedModel;
    const startModel = (wantedModel && CN_MODELS.image.items.find(m => m.n === wantedModel)) ||
      CN_MODELS.image.items.find(m => m.n === 'Nano Banana Pro') ||
      CN_MODELS.image.items[0];
    applyModel(startModel);
    // синхронизируем hash со стартовой моделью, чтобы F5 её не сбрасывал
    rememberModel(startModel.n);

    // модалка «Соглашение о загрузке медиа» (перед загрузкой с устройства)
    function openUploadAgreement(onAgree) {
      const lastFocus = document.activeElement;
      const logo = '<svg class="agree-logo" viewBox="0 0 48 48" aria-hidden="true">' +
        '<defs><linearGradient id="agl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF4D6D"/><stop offset="1" stop-color="#FF8A3D"/></linearGradient></defs>' +
        '<rect width="48" height="48" rx="13" fill="url(#agl)"/>' +
        '<path d="M15 15l11 9-11 9" fill="none" stroke="#1A0E0C" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<circle cx="33.5" cy="33.5" r="3.6" fill="#1A0E0C"/></svg>';
      const back = document.createElement('div'); back.className = 'cn-modal-backdrop';
      back.innerHTML =
        '<div class="cn-modal cn-modal--agree" role="dialog" aria-modal="true" aria-label="Соглашение о загрузке медиа">' +
          '<div class="agree-head">' + logo + '<button class="agree-close" type="button" aria-label="Закрыть">✕</button></div>' +
          '<h3 class="agree-title">Соглашение о загрузке медиа</h3>' +
          '<div class="agree-item"><b>Загрузка соответствует условиям CaretNeuro</b>' +
            '<p>В текущем демо файл остаётся в браузере и используется только для предпросмотра. Перед production-запуском будут применяться утверждённые <a href="privacy.html" target="_blank" rel="noopener">условия и политика</a>.</p></div>' +
          '<div class="agree-item"><b>Загружаемые медиа — мои</b>' +
            '<p>Я подтверждаю, что владею или имею разрешение использовать все загружаемые материалы для генерации контента.</p></div>' +
          '<div class="agree-item"><b>Люди на изображениях дали согласие</b>' +
            '<p>У вас должно быть разрешение на каждое узнаваемое лицо. Используйте ИИ ответственно.</p></div>' +
          '<div class="agree-item"><b>Я понимаю, что генерация расходует кредиты</b>' +
            '<p>В демо кредиты не списываются; расчёт и списание появятся после подключения backend.</p></div>' +
          '<div class="cn-modal-actions">' +
            '<button class="cn-btn cn-btn--ghost" data-no>Отмена</button>' +
            '<button class="cn-btn cn-btn--grad" data-yes>Согласен, продолжить</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(back);
      requestAnimationFrame(() => back.classList.add('open'));
      const close = () => { back.classList.remove('open'); setTimeout(() => back.remove(), 170); document.removeEventListener('keydown', onKey); if (lastFocus?.focus) lastFocus.focus(); };
      const onKey = e => { if (e.key === 'Escape') close(); else trapModalTab(back, e); };
      back.addEventListener('pointerdown', e => { if (e.target === back) close(); });
      back.querySelector('.agree-close').addEventListener('click', close);
      back.querySelector('[data-no]').addEventListener('click', close);
      back.querySelector('[data-yes]').addEventListener('click', () => { close(); if (onAgree) onAgree(); });
      document.addEventListener('keydown', onKey);
      setTimeout(() => back.querySelector('[data-yes]').focus(), 30);
    }

    // модалка «Библиотека генераций» (демо-сетка изображений)
    function openLibrary() {
      const lastFocus = document.activeElement;
      const grads = [
        'radial-gradient(circle at 30% 30%, #FF8A3D, #2a1610)',
        'radial-gradient(circle at 70% 40%, #FF4D6D, #2a1014)',
        'conic-gradient(from 120deg at 50% 50%, #FF4D6D, #FF8A3D, #FF4D6D)',
        'linear-gradient(135deg, #7DE0E8, #2B8BC5)',
        'linear-gradient(135deg, #8B87FF, #4A46C7)',
        'radial-gradient(circle at 50% 70%, #ff7a5a, #241014)',
        'linear-gradient(135deg, #E4F07D, #8B9841)',
        'linear-gradient(135deg, #FF74C9, #A7377E)',
        'radial-gradient(circle at 40% 30%, #FFE08A, #FF4D6D)',
        'linear-gradient(135deg, #7BE28F, #2C9C66)',
        'radial-gradient(circle at 60% 40%, #FFB36B, #3a1d12)',
        'conic-gradient(from 0deg, #FF4D6D, #FF8A3D, #7DE0E8, #FF4D6D)',
      ];
      const back = document.createElement('div'); back.className = 'cn-modal-backdrop';
      back.innerHTML =
        '<div class="cn-modal cn-modal--wide" role="dialog" aria-modal="true" aria-label="Библиотека генераций">' +
          '<div class="lib-head"><h3>Библиотека генераций</h3><button class="lib-close" type="button" aria-label="Закрыть">✕</button></div>' +
          '<div class="lib-grid">' +
            grads.map((g, i) => '<button class="lib-tile" type="button" style="background:' + g + '" aria-label="Генерация ' + (i + 1) + '"></button>').join('') +
          '</div>' +
        '</div>';
      document.body.appendChild(back);
      requestAnimationFrame(() => back.classList.add('open'));
      const close = () => { back.classList.remove('open'); setTimeout(() => back.remove(), 170); document.removeEventListener('keydown', onKey); if (lastFocus?.focus) lastFocus.focus(); };
      const onKey = e => { if (e.key === 'Escape') close(); else trapModalTab(back, e); };
      back.addEventListener('pointerdown', e => { if (e.target === back) close(); });
      back.querySelector('.lib-close').addEventListener('click', close);
      back.querySelectorAll('.lib-tile').forEach(t => t.addEventListener('click', () => { close(); cnToast('Добавлено из библиотеки'); }));
      document.addEventListener('keydown', onKey);
    }
  }
})();
