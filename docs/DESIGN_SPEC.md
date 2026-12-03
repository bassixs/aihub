# DESIGN_SPEC.md — Визуальная и UX-спецификация AIHub One (Этап 01.4)

Спецификация актуализирована по результатам этапов 01, 01.1, 01.2, 01.3 и **01.4 (Performance Optimization & Fluid Motion)** на базе пяти референсов Plumar One (`screen-1` – `screen-5`).

---

## 1. Унифицированное жидкое оптическое стекло (`LuminousFrame 2.0`, Zero-Blur Architecture)

1. **Единая визуальная природа при нулевой стоимости CSS-размытия:**
   - Модуль [organicGlow.ts](file:///c:/Users/User/Desktop/AI/aihub/src/utils/organicGlow.ts) и стили [luminous.css](file:///c:/Users/User/Desktop/AI/aihub/src/styles/luminous.css) используют одинаковую природу свечения для `PromptComposer`, `ProjectOverlay` и `GenerationResultCard`.
   - **Без `filter: blur(...)` на больших анимированных слоях:** плавность молочно-голубого ореола достигается заранее смягчёнными многоступенчатыми радиальными градиентами и тонкой периметральной вуалью (**2 широких перекрывающихся поля внешней ауры** `.luminous-orb--1..2` + **1 мягкая кромка** `.luminous-caustic--1`), что исключает тяжёлую GPU-перерисовку (`RasterTask` снижен с 6090 до 3016).
   - **Единый общий цикл `GlowScheduler`:** вместо отдельного `requestAnimationFrame` на каждый смонтированный экземпляр все активные рамки обслуживаются одним централизованным планировщиком в [organicGlow.ts](file:///c:/Users/User/Desktop/AI/aihub/src/utils/organicGlow.ts) (макс. 1 активный `rAF` для свечения), с автоматическим троттлингом/паузой при скрытии центрального поля (`isOccluded` / `paused`), выходе из вьюпорта или активном перелёте окна (`isTransitioning`).
   - **Без отдельных кругов, пятен, резких лучей и пересвеченных белых областей:** световой поток воспринимается как единая полупрозрачная матово-фарфоровая стеклянная среда, плавно смешивающая голубые, ледяные, серебристые и тонкие перламутровые оттенки.
   - В состоянии `processing` карточка результата сохраняет ту же молочно-фарфоровую природу, что и главное поле ввода, но с более живым переливом и двумя внутренними вуалями (`.luminous-processing-halo`, `.luminous-processing-wave`); нижняя панель метаданных и кнопка «Остановить» всегда чётко читаются поверх фоновой среды (`z-index: 4`).
   - Сохранены все 3 пресета в `TopNotch → Настройки`: **`Воздушный`** (`soft`), **`Стекло`** (`plumar`, по умолчанию), **`Насыщенный`** (`vivid`) и поддержка `prefers-reduced-motion`.

---

## 2. Пространственная система анимаций и адаптивный регулятор (`Spatial Motion + Pure GPU FLIP`)

1. **Чистые GPU-трансформации без Layout/Reflow ([ProjectOverlay.tsx](file:///c:/Users/User/Desktop/AI/aihub/src/components/ProjectOverlay/ProjectOverlay.tsx), [TopNotch.tsx](file:///c:/Users/User/Desktop/AI/aihub/src/components/TopNotch/TopNotch.tsx)):**
   - `ProjectOverlay` больше не анимирует `left`, `top`, `width`, `height` и `borderRadius` по кадрам: вместо этого вычисляется дельта относительно целевого фиксированного контейнера (`x`, `y`, `scaleX`, `scaleY`, `opacity`) — анимация открытия, закрытия и прерывания в полёте идёт полностью на композиторе (число `Layout` в 5 циклах снизилось с 216 до 41).
   - `TopNotch` морфится между компактным вырезом и раскрытой панелью с помощью GPU `scaleX` на `.top-notch-morph` и трансформаций `x` на боковых SVG-галтелях, не вызывая покадрового `Layout`/`Reflow` на шапке.
   - Убраны тяжёлые полноэкранные `filter: blur(10px)` на `.app-canvas--blurred` и `backdrop-filter: blur(...)` на оверлейной/вырезной подложке в пользу лёгкого полупрозрачного тонирования.
2. **Адаптивный регулятор кадров ([performanceGovernor.ts](file:///c:/Users/User/Desktop/AI/aihub/src/utils/performanceGovernor.ts)):**
   - Скользящее окно из 28 кадров отслеживает фактическую длительность кадра без React-рендеров и выставляет `[data-perf-tier="high" | "balanced" | "lite"]` на `.app-shell`: при стабильных просадках декоративный темп свечения плавно адаптируется (включая `balanced` / `lite`), а при восстановлении кадров возвращается в `high`.

1. **Единые калиброванные пружины ([motion.ts](file:///c:/Users/User/Desktop/AI/aihub/src/utils/motion.ts)):**
   - `MAC_SPRING_SPATIAL_WINDOW` (`stiffness: 220, damping: 27, mass: 0.94`, ~480–580 мс) — пространственные FLIP-трансформации больших окон.
   - `MAC_SPRING_NOTCH` (`stiffness: 330, damping: 31, mass: 0.84`, ~300–350 мс) — физический морфинг верхней панели.
   - `MAC_SPRING_MENU` (`stiffness: 410, damping: 33, mass: 0.72`, ~250–320 мс) — поповеры и выпадающие меню.
   - `MAC_SPRING_MICRO` (`stiffness: 480, damping: 34, mass: 0.65`, ~160–210 мс) — вложения, вкладки, сетка проектов, высота поля ввода.
   - `MAC_SPRING_PRESS` (`stiffness: 580, damping: 32, mass: 0.5`) — тактильный отклик кнопок.
2. **Карточка проекта ↔ Рабочее окно и Композер → Окно ([spatialRegistry.ts](file:///c:/Users/User/Desktop/AI/aihub/src/utils/spatialRegistry.ts), [ProjectOverlay.tsx](file:///c:/Users/User/Desktop/AI/aihub/src/components/ProjectOverlay/ProjectOverlay.tsx)):**
   - При создании проекта `ProjectOverlay` стартует из точных координат, размеров и скруглений (`28 px`) центрального `PromptComposer`, а сам композер мягко уступает пространство (`composerMorphed`).
   - При открытии существующего проекта `ProjectOverlay` физически разворачивается из фактической позиции и геометрии карточки (`20 px` → `28 px`), пока исходная карточка скрыта (`hiddenCardProjectId`), синхронно проявляя рабочую область поверх тёмной вуали карточки (`.overlay-card-veil`).
   - При закрытии окно физически сворачивается обратно в актуальные координаты карточки в сетке (сохраняя кликабельность карточки для мгновенного прерывания и обратного разворота в полёте), а DOM-элемент удерживается до завершения анимации; если карточка вне видимой области или удалена, используется плавное пространственное затухание со снижением и масштабированием.
3. **Физический морфинг `TopNotch` ([TopNotch.tsx](file:///c:/Users/User/Desktop/AI/aihub/src/components/TopNotch/TopNotch.tsx)):**
   - Единая оболочка `.top-notch-morph` физически меняет `width`, `borderBottomLeftRadius`/`borderBottomRightRadius` (`15 px` ↔ `20 px`) и `layout`-высоту при раскрытии/сворачивании и переключении вкладок с сохранением боковых SVG-галтелей.
4. **Меню и поповеры от триггера:**
   - `CapabilitiesPopover` и меню карточки вырастают из `transformOrigin` своей кнопки вызова (`calcPopoverPosition`) без размытия текста на переднем плане.
5. **Микровзаимодействия:**
   - Плавный авто-рост высоты `PromptComposer` и `ProjectOverlay` (`transition: height`), `LayoutGroup` в `ProjectsSection` при появлении первого проекта и перестроении сетки, анимированные вложения `AttachmentChip`, бесшовное проявление результата генерации.

---

## 3. Адаптивность (7 проверенных разрешений)

Проверено автоматически в Playwright (`e2e/prototype.spec.ts`) с нулевым горизонтальным переполнением (включая внутренний скролл `overlay-workspace` на `390×844`):
- Desktop: `1920×1080`, `1440×900`, `1366×768`, `1024×768`
- Tablet: `768×1024`
- Mobile: `390×844`, `320×568`
