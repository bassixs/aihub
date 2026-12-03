# ARCHITECTURE.md — Новая архитектура интерфейса AIHub One (v2)

Документ описывает SPA-архитектуру этапа 01 в ветке `redesign/v2`. Исходная статическая версия сохранена в ветках `main` и `audit/baseline`.

---

## 1. Архитектурная схема SPA

```mermaid
flowchart TD
    Root["index.html -> src/main.tsx -> App.tsx"] --> Shell["app-shell (светлый точечный фон + CSS-токены)"]
    Shell --> Notch["TopNotch (верхняя панель + размытие фона)"]
    Shell --> Canvas["app-canvas"]
    Canvas --> Composer["PromptComposer (внутри LuminousFrame)"]
    Canvas --> Projects["ProjectsSection (скрыт при 0 проектов)"]
    Shell --> Overlay["ProjectOverlay (внутри LuminousFrame)"]
    Overlay --> Popover["CapabilitiesPopover (Lite / Ultra + модели)"]
    Overlay --> ResultCard["GenerationResultCard (LuminousFrame: 7 состояний)"]
    Composer --> Store["useAppStore (Zustand + localStorage persist)"]
    Projects --> Store
    Overlay --> Store
    Notch --> Store
    Store --> Adapter["mockGenerationAdapter (тестовый адаптер + AbortController)"]
```

---

## 2. Структура проекта (`redesign/v2`)

```text
aihub/
├── docs/
│   ├── DESIGN_SPEC.md               # Визуальная спецификация Plumar One
│   ├── stage01-artifacts/           # Скриншоты (01..09) и demo-recording.webm
│   └── ...                          # AUDIT.md, ISSUE_REGISTER.md, ROADMAP.md, HANDOFF.md
├── e2e/
│   └── prototype.spec.ts            # Сквозные тесты и видеозапись (Playwright)
├── public/assets/                   # Сохранённые SVG-иконки моделей/нод и gallery/*.webp
├── src/
│   ├── components/
│   │   ├── LuminousFrame/           # Стеклянная рамка и переливы (7 состояний)
│   │   ├── TopNotch/                # Компактная чёрная верхняя панель с блюром фона
│   │   ├── PromptComposer/          # Центральный ввод идеи, drag-and-drop, голос, быстрые действия
│   │   ├── ProjectsSection/         # Условная лента проектов, поиск, переименование, удаление
│   │   ├── CapabilitiesPopover/     # Popover сравнения Lite/Ultra и выбора модели
│   │   └── ProjectOverlay/          # Плавающее окно проекта и GenerationResultCard
│   ├── data/
│   │   ├── models.ts                # Каталог моделей (адаптация CN_MODELS) и возможности
│   │   └── placeholders.ts          # Примеры запросов и быстрые действия
│   ├── services/
│   │   └── mockGenerationAdapter.ts # Тестовый адаптер генерации с AbortController
│   ├── store/
│   │   └── useAppStore.ts           # Единый Zustand store с persist в localStorage
│   ├── styles/
│   │   ├── tokens.css               # Светлые дизайн-токены и переменные свечения
│   │   ├── global.css               # Лейауты, TopNotch, Overlay, адаптив (390px)
│   │   └── luminous.css             # Анимации оптического стекла + prefers-reduced-motion
│   ├── types/project.ts             # Строгая типизация домена
│   ├── utils/fileAttachments.ts     # Локальное чтение вложений и проверка SpeechRecognition
│   ├── __tests__/                   # Модульные и компонентные тесты (Vitest)
│   ├── App.tsx
│   └── main.tsx
├── package.json
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
└── playwright.config.ts
```

---

## 3. Ключевые инженерные решения

1. **Компонентная изоляция:** вместо 15 HTML-страниц с ручным дублированием шапок — единое React-приложение с общим store (`useAppStore`) и мгновенным открытием проектов поверх главного экрана (`ProjectOverlay`).
2. **Оптическое свечение `LuminousFrame`:** реализовано на чистом CSS (`transform`, `opacity`, `filter: blur`, градиентные маски) без тяжёлого Canvas-рендеринга, с 7 явными состояниями и поддержкой `prefers-reduced-motion`.
3. **Честная граница прототипа:** все места, требующие сервера (генерация, баланс, будущие режимы `Canvas Pro` и `Cut`), изолированы в `mockGenerationAdapter` и `TopNotch`, что позволит на Фазе 2–3 заменить адаптер на реальный API-клиент без переписывания UI-слоя.
