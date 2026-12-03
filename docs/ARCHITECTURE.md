# ARCHITECTURE.md — Текущая архитектура AIHub (CaretNeuro)

Документ описывает фактическую архитектуру репозитория на уровне baseline-среза `53043a512aea99d876047094bf6f2dcd0a9f524c`.

---

## 1. Общая архитектурная схема

Проект построен как классический **статический Multi-Page Application (MPA)** без этапа сборки, без backend и без единого менеджера состояния.

```mermaid
flowchart TD
    Browser["Браузер пользователя"] --> StaticFiles["15 статических HTML-страниц"]
    StaticFiles --> CSS["css/style.css (1657 строк, Plasma Sunset)"]
    StaticFiles --> MainJS["js/main.js (UI, CN_MODELS, мок-генерация, поиск)"]
    StaticFiles --> CDN["CDN: GSAP 3.12.5, Lenis 1.1.14, Google Fonts (4 страницы)"]
    CanvasHTML["canvas.html (Галерея)"] --> StoreJS["js/canvas-store.js"]
    BoardHTML["canvas-board.html (Редактор)"] --> StoreJS
    BoardHTML --> CanvasJS["js/canvas.js (Граф, SVG-рёбра, Undo/Redo)"]
    StoreJS --> LS[("window.localStorage\ncn_canvas_list, cn_canvas_<id>")]
    CanvasJS --> LS
    MainJS --> LS
    CanvasJS -. "Отсутствует" .-> Backend["Backend / БД / API-прокси / Платежи (НЕ РЕАЛИЗОВАНО)"]
```

---

## 2. Структура файлов и каталогов

```text
aihub/
├── .github/workflows/static-checks.yml   # CI: запуск npm test (Node 22)
├── .env.example                          # Шаблон будущих серверных секретов (не используется в коде)
├── .gitignore
├── package.json                          # Только script "test": "node _build/check-project.mjs"
├── README.md                             # Описание прототипа и планируемых шагов
├── CaretNeuro — Нейросети и API-ключи.docx  # Спецификация моделей и ключей для заказчика
├── _build/
│   ├── check-project.mjs                 # Статический чекер HTML/JS
│   └── gen-ai-doc.js                     # Генератор .docx (требует пакет docx, отсутствующий в package.json)
├── assets/
│   ├── favicon.svg
│   ├── gallery/*.webp                    # 4 демо-изображения для веера в image-studio.html (~365 КБ суммарно)
│   ├── icons/*.svg                       # 7 UI-иконок (через CSS mask-image)
│   ├── model-icons/*.svg                 # 18 логотипов нейросетей
│   └── node-icons/*.svg                  # 8 иконок типов нод Canvas
├── css/
│   └── style.css                         # Монолитный файл стилей (~128 КБ, 1657 строк)
├── js/
│   ├── main.js                           # Основной клиентский скрипт (~64 КБ, 1065 строк)
│   ├── canvas.js                         # Движок доски Canvas (~44 КБ, 850 строк)
│   └── canvas-store.js                   # Обёртка над localStorage для списка и тел холстов (58 строк)
└── *.html                                # 15 отдельных HTML-страниц
```

---

## 3. Карта страниц и паттерны layout

В проекте используются **4 разных каркаса (shell)**, HTML-код которых дублируется вручную:

| Каркас | Страницы | Особенности |
|---|---|---|
| **App Top Bar (`header.appbar`)** | `index.html`, `image-studio.html`, `video-studio.html`, `audio-studio.html`, `marketing-studio.html`, `cinema-studio.html`, `ai-influencer.html`, `canvas.html` | Верхняя липкая панель с мега-меню моделей (`CN_MODELS`), поиском, кнопкой «Улучшить», аватаром `Ф`. В `audio-studio.html` добавляется левый rail `.audio-rail` и нижний док `.audio-dock`. |
| **Marketing / Info Header (`header.site-head`)** | `pricing.html`, `privacy.html` | Упрощённая шапка сайта с кнопками «Войти» / «Начать бесплатно» и длинным скроллом; подключает GSAP + Lenis. |
| **App Sidebar (`div.app > aside.side + .topbar`)** | `dashboard.html`, `create.html` | Левый сайдбар с фиксированным блоком кредитов (`340 / 1000`), верхний `.topbar`; подключает GSAP. |
| **Auth Split (`div.auth-wrap`)** | `login.html`, `register.html` | Двухколоночный макет входа/регистрации без общей шапки. |
| **Canvas Workspace (`div.board`)** | `canvas-board.html` | Полноэкранный холст `100vh` с плавающими панелями (`.board-tl`, `.board-tr`, `.board-rail`, `.board-dock`). |

---

## 4. Клиентский JavaScript и управление состоянием

Единого state-менеджера нет; состояние фрагментировано:

1. **Каталог моделей (`window.CN_MODELS` в `js/main.js:382-445`):**
   - Единственный структурированный справочник в проекте: категории `image` (17 моделей), `video` (11 элементов + 8 семейств с версиями), `audio` (3 модели).
   - Используется для динамической генерации меню в `.appbar`, `<select data-models>` и иконок.
   - При этом `video-studio.html` дублирует логику маппинга иконок (`iconFor`) и рендера версий в 272 строках inline-скрипта (`video-studio.html:262-533`).
2. **UI-состояние страниц:** хранится напрямую в DOM-классах (`.active`, `.open`, `.has-media`, `.sent`) без синхронизации между страницами.
3. **Персистентность:**
   - `cn_canvas_list` (`localStorage`): массив метаданных холстов `[{ id, title, nodes, updatedAt }]`.
   - `cn_canvas_<id>` (`localStorage`): состояние конкретного холста `{ title, view: { x, y, k }, links: [[from, to]], items: string[] }`.
   - `cn_image_model`, `cn_cookie`, `cn_countdown_end:*` (`localStorage`); `cn_visited` (`sessionStorage`).

---

## 5. Архитектура нодового редактора Canvas (`js/canvas.js`)

```mermaid
flowchart LR
    HTML["canvas-board.html\n(.canvas-wrap > .node-layer + svg.edges)"] --> Init["Инициализация\nrestore() по #id или #snapshot"]
    Init --> DOM["DOM-элементы (.node, .sticky, .board-item)"]
    DOM --> MO["MutationObserver\n(childList, subtree, style, class)"]
    MO --> Save["scheduleSave() -> serialize()\n(сохраняет outerHTML каждого элемента)"]
    Save --> LS[("localStorage")]
    Save --> Hist["Undo/Redo стек (до 50 JSON-строк)"]
```

Ключевые технические характеристики Canvas:
- **Рендеринг:** нативные DOM-элементы (`position: absolute` внутри `.node-layer` с CSS-трансформацией `translate(x, y) scale(k)`) + слой `<svg class="edges">` для кубических кривых Безье.
- **Сериализация:** сохраняются не доменные данные нод, а их **сырые HTML-строки `outerHTML`** (`serialize()`), а при восстановлении (`applyState()`) пропускаются через клиентский фильтр `safeItemFromHTML()`.
- **Порты и связи:** поддерживаются порты `.port.in` / `.port.out` (перетаскивание создаёт ребро `a>b` в `Map` и массиве `links`), но **логика выполнения графа (execution engine) и передача данных между нодами полностью отсутствуют**.
- **Внутренние ноды генерации (`image`, `video`):** вставляются в DOM как HTML-шаблоны (`TPL` в `js/canvas.js:570-605`), но их кнопки (`+`, выбор модели, счётчик `1/4`, настройки, запуск `✦`) не подключены к обработчикам событий.

---

## 6. Интеграции, безопасность и инфраструктура

- **Backend и API:** полностью отсутствуют. Файлы `.env.example` и `CaretNeuro — Нейросети и API-ключи.docx` фиксируют только планируемые интеграции (fal.ai, Replicate, PiAPI, Anthropic Claude, OpenAI, GigaChat, YandexGPT, ElevenLabs, Yandex SpeechKit, VK ID, SMTP, ЮKassa).
- **Безопасность:**
  - Секреты в коде не обнаружены (проверен весь репозиторий).
  - Клиентская санитизация `safeItemFromHTML` защищает от базовых XSS при восстановлении `#snapshot` из URL, но жёстко блокирует любые внешние `src`/`href` (кроме `assets/` и `#`), что делает невозможным отображение удалённых медиарезультатов в текущем виде.
  - В `js/canvas.js:832` отсутствует `CSS.escape()` при поиске ноды по `#node=...`.
  - CDN-скрипты (`cdn.jsdelivr.net`) подключены без `integrity` (SRI).
