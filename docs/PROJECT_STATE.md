# PROJECT_STATE.md — Фактическое состояние проекта AIHub

- **Дата обновления:** 2026-12-03 (Этап 01.4 — Performance Optimization & Fluid Motion)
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
| Стили и свет | Zero-blur `LuminousFrame 2.0` (`src/utils/organicGlow.ts`, `src/styles/luminous.css`, `tokens.css`: единый `GlowScheduler` на `rAF`, 2 многоступенчатые ауры + 1 кромка + 1 волна `processing`, `paused` при перекрытии/перелёте, адаптивный регулятор `src/utils/performanceGovernor.ts`) |
| Пространственный Motion | `motion/react` + чистый GPU FLIP (`x`, `y`, `scaleX`, `scaleY`, `opacity`) в `ProjectOverlay.tsx` и `TopNotch.tsx` + `src/utils/spatialRegistry.ts` + `src/utils/motion.ts` |
| Управление состоянием | Zustand 5 + `persist` поверх `safeLocalStorage` (плюс эфемерные поля `overlayOrigin`, `hiddenCardProjectId`, `composerMorphed` в памяти) |
| Медиахранилище | IndexedDB (`src/services/mediaStorage.ts`, БД `aihub_media_v2` / `blobs`) с фолбэком в `Map` |
| Тестирование и профилирование | Vitest 3 (4 файла, 23 теста), Playwright E2E (7 разрешений, проверки прерываний и `V2-001`–`V2-011`), автоматизированный CDP-профайлер `scripts/profile-stage01.4.mjs` (`docs/stage01.4-artifacts/{before,after}`), видеозаписи `docs/stage01.3-artifacts/{before,after}`, обязательный E2E-гейт в `.github/workflows/deploy-pages.yml` |
| Backend / БД / AI API | **Отсутствует** (`mockGenerationAdapter`) |

---

## 2. Матрица функциональности этапа 01.4

### Реально работает (клиентский SPA-прототип)
- **Плавный рендеринг без лагов (Этап 01.4):**
  - В 20 последовательных циклах открытия/закрытия на реальном GPU (CPU ×1): **55.7 FPS** (`cycles16to20`: **57.5 FPS**, `avgMs`: **17.96 мс** вместо `24.97 мс`, `maxMs`: **66.6 мс** вместо `166.6 мс`, число `Layout` снижено с `855` до `162`, `RasterTask` за 5 циклов — с `6090` до `3016`, `Long Tasks`: **0**).
  - В синтетическом стресс-тесте с замедлением **CPU Throttling ×4**: **50.7 FPS** (`avgMs`: **19.71 мс** вместо `28.62 мс`), автоматическое включение режима `[data-perf-tier="balanced"]`.
- **Унифицированное жидкое стекло (`LuminousFrame 2.0`):** единый молочно-голубой перелив главного поля и карточки генерации без `filter: blur(...)` и без прожекторных пятен; 3 пресета свечения (`Воздушный`, `Стекло`, `Насыщенный`); поддержка `prefers-reduced-motion`.
- **Пространственная система окон macOS (Pure GPU FLIP):** открытие из `PromptComposer` / `ProjectCard`, закрытие обратно в карточку, прерывание кликом в полёте, GPU-морфинг `TopNotch` (`scaleX`), раскрытие поповеров из триггера.
- **Устойчивость хранения (`V2-001`–`V2-012`):** IndexedDB для вложений, `safeLocalStorage`, изоляция черновиков, `ConfirmDialog`, `useFocusTrap`, послойный `Escape`.

### Без изменений (Фазы 2–4)
- `mockGenerationAdapter`, демо-баланс (`0 фр`), `Lite · превью` / `Ultra · превью`, отключённые `Canvas Pro` и `Cut`.
