# PROJECT_STATE.md — Фактическое состояние проекта AIHub

- **Дата обновления:** 2026-12-03 (Этап 01.3 — Liquid Glass & Spatial Motion)
- **Репозиторий:** `https://github.com/bassixs/aihub`
- **Ветка исходной версии (`main`):** `53043a512aea99d876047094bf6f2dcd0a9f524c` (нетронута)
- **Ветка базового аудита (`audit/baseline`):** `d505a00bcd566ac5ce38bef8c6a61c7a58537d4e` (отправлена на GitHub)
- **Активная ветка прототипа (`redesign/v2`):** React + TypeScript + Vite SPA-прототип по референсу Plumar One (публичная версия GitHub Pages: `https://bassixs.github.io/aihub/`)

---

## 1. Технологический стек (`redesign/v2`)

| Слой | Реализация |
|---|---|
| UI-фреймворк | React 19 + TypeScript (`strict: true`) |
| Сборка | Vite 6 (`vite.config.ts`, `base: '/aihub/'`) |
| Стили и свет | Единое жидкое стекло `LuminousFrame 2.0` (`src/utils/organicGlow.ts`, `src/styles/luminous.css`, `tokens.css`: 3 сверхшироких поля + 2 вуали кромки + 2 внутренних вуали `processing`, `rAF`, 0 перерисовок React) |
| Пространственный Motion | `motion/react` + реестр координат `src/utils/spatialRegistry.ts` + пружинные токены `src/utils/motion.ts` (FLIP-трансформация `PromptComposer` → окно и `ProjectCard` ↔ окно с прерыванием в полёте, физический морфинг `TopNotch`, `LayoutGroup`) |
| Управление состоянием | Zustand 5 + `persist` поверх `safeLocalStorage` (плюс эфемерные поля `overlayOrigin`, `hiddenCardProjectId`, `composerMorphed` в памяти) |
| Медиахранилище | IndexedDB (`src/services/mediaStorage.ts`, БД `aihub_media_v2` / `blobs`) с фолбэком в `Map` |
| Тестирование и CI | Vitest 3 (4 файла, 23 теста), Playwright E2E (7 разрешений, проверки прерываний и `V2-001`–`V2-011`), сравнительные видео до/после (`docs/stage01.3-artifacts/before` и `after`), обязательный E2E-гейт в `.github/workflows/deploy-pages.yml` |
| Backend / БД / AI API | **Отсутствует** (`mockGenerationAdapter`) |

---

## 2. Матрица функциональности этапа 01.3

### Реально работает (клиентский SPA-прототип)
- **Унифицированное жидкое стекло (`LuminousFrame 2.0`):** единый молочно-голубой перелив главного поля и карточки генерации без светлых пятен и прожекторов; 3 пресета свечения (`Воздушный`, `Стекло`, `Насыщенный`); поддержка `prefers-reduced-motion`.
- **Пространственная система окон macOS:**
  - Создание проекта физически трансформирует центральное поле ввода в рабочее окно;
  - Открытие проекта плавно разворачивает конкретную карточку в большое окно с сохранением визуальной преемственности, а закрытие сворачивает окно обратно в её координаты (с запасным сценарием при уходе карточки за экран);
  - Повторные быстрые клики во время движения корректно прерывают и разворачивают анимацию без потери скорости и без зависших слоёв.
- **Физическая верхняя панель `TopNotch` и поповеры:** плавный морфинг ширины, высоты и скруглений единого контейнера, вырастание `CapabilitiesPopover` и меню карточки из триггера (`transformOrigin`).
- **Устойчивость хранения (`V2-001`–`V2-012`):** IndexedDB для вложений, `safeLocalStorage`, изоляция черновиков, `ConfirmDialog`, `useFocusTrap`, послойный `Escape`.

### Без изменений (Фазы 2–4)
- `mockGenerationAdapter`, демо-баланс (`0 фр`), `Lite · превью` / `Ultra · превью`, отключённые `Canvas Pro` и `Cut`.
