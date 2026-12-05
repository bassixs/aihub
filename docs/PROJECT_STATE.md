# PROJECT_STATE.md — Фактическое состояние Nova

- **Дата обновления:** 2026-12-05. Первая волна P1 закрыта. 101–103 и 203 интегрированы. Подготовлены параллельные назначения 104 и 501 на базе 25c8871fe40c48b0202c160bc1438d32fd622d54. [Решение о старте](DECISION_LOG.md#nova-dec-005--согласование-запуска-016)
- **Репозиторий:** `https://github.com/bassixs/aihub`
- **Ветка исходной версии (`main`):** `53043a512aea99d876047094bf6f2dcd0a9f524c` (нетронута)
- **Ветка базового аудита (`audit/baseline`):** `d505a00bcd566ac5ce38bef8c6a61c7a58537d4e` (отправлена на GitHub)
- **Активная ветка прототипа (`redesign/v2`):** React + TypeScript + Vite SPA-прототип по референсу Plumar One (публичная версия GitHub Pages: `https://bassixs.github.io/aihub/`)
- **База независимого аудита:** `4cd67b6ff08de1435a520285de505ef16c626e09`. [Результаты аудита](audits/2026-12-03-independent-audit.md) · [Реестр 01.6](TASK_REGISTRY.md)

---

## 1. Технологический стек (`redesign/v2`)

| Слой | Реализация |
|---|---|
| UI-фреймворк | React 19 + TypeScript (`strict: true`) |
| Сборка | Vite 6 (`vite.config.ts`, `base: '/aihub/'`) |
| Стили и свет | Zero-blur `LuminousFrame 2.0` (`src/utils/organicGlow.ts`, `src/styles/luminous.css`, `tokens.css`: единый `GlowScheduler` на `rAF`, 2 многоступенчатые ауры + 1 кромка + 1 волна `processing`, `paused` при перекрытии/перелёте, адаптивный регулятор `src/utils/performanceGovernor.ts` с ручным переключением `high`/`balanced`/`lite`) |
| Пространственный Motion | `motion/react` + чистый двухосевой GPU FLIP (`x`, `y`, `scaleX`, `scaleY`, `opacity`): `ProjectOverlay.tsx` и обновлённый `TopNotch.tsx` (`134×28` капсула с эллиптической компенсацией скруглений, панель вне потока документа и страховочный сброс `400 мс`) |
| Управление состоянием | Zustand 5 с транзакционным снимком в IndexedDB по NOVA-DEC-009. Старый ключ localStorage используется для однократного импорта (плюс эфемерные поля `overlayOrigin`, `hiddenCardProjectId`, `composerMorphed` в памяти) |
| Медиахранилище | IndexedDB (`src/services/mediaStorage.ts`, БД `aihub_media_v2` / `blobs`) с фолбэком в `Map` |
| Тестирование и профилирование | Vitest 3 (46 тестов), Playwright E2E (37 сценариев, включая хранение и совместимость ID), проверки интерфейса (7 разрешений, 32 цикла `TopNotch`, прерывания, `high`/`balanced`/`lite`, `reduced-motion`), CDP-профайлеры `scripts/profile-stage01.4.mjs` и `scripts/verify-stage01.5.mjs`, обязательный E2E-гейт в `.github/workflows/deploy-pages.yml` |
| Backend / БД / AI API | **Отсутствует** (`mockGenerationAdapter`) |

---

## 2. Матрица функциональности этапов 01.4–01.5

### Реально работает (клиентский SPA-прототип)
- **Компактная чёлка `TopNotch` и стабильность закрытия (Этап 01.5):**
  - Верхняя горизонтальная полоса (`.top-edge-hairline`) удалена. Свёрнутая чёлка имеет форму `134 × 28 px` со скруглениями `15 px` и надписью Nova One.
  - В **30 последовательных циклах** открытия/закрытия (`scripts/verify-stage01.5.mjs`) через крестик, `Escape` и клик вне панели с переключением вкладок: **59.7 FPS** (`avgMs: 16.75 мс`, `p95Ms: 16.8 мс`, `Long Tasks: 0`) на GPU (CPU ×1) и **53.1 FPS** (`avgMs: 18.85 мс`) при CPU Throttling ×4; финальная геометрия стабильно возвращается в `134 × 28 px` (`panelCountAfterClose = 0`, `triggerOpacity = "1"`).
- **Профилирование окон (этапы 01.4–01.5):**
  - В 20 последовательных циклах `ProjectOverlay` на реальном GPU (CPU ×1): **55.3 FPS** (`cycles16to20`: **57.1 FPS**, `avgMs`: **18.09 мс**, `cdpLayoutCount`: **165**), при CPU Throttling ×4 — **50.2 FPS** (`finalPerfTier = "balanced"`).
- **Унифицированное жидкое стекло (`LuminousFrame 2.0`):** единый молочно-голубой перелив главного поля и карточки генерации без `filter: blur(...)` и без прожекторных пятен; 3 пресета свечения (`Воздушный`, `Стекло`, `Насыщенный`); поддержка `prefers-reduced-motion`.
- **Пространственная система окон macOS (Pure GPU FLIP):** открытие из `PromptComposer` / `ProjectCard`, закрытие обратно в карточку, прерывание кликом в полёте, раскрытие поповеров из триггера, приоритет `Escape` для `TopNotch` поверх `ProjectOverlay`.
- **Локальные данные и диалоги:** IndexedDB хранит проекты, историю, черновики, ревизии и вложения. В 01.6 приняты обработка отказов хранения, защита конкурентных записей и стабильное закрытие TopNotch через Escape. Очистка вложений и фокус остаются в реестре. См. [актуальные статусы](ISSUE_REGISTER.md).
- **Совместимость бренда:** в каталоге Nova Core использует `nova-core-1`. Исторический ID `aihub-core-1` явно разрешается в `nova-core-1`. Неизвестный ID даёт явный отказ с сохранением черновика и истории. Путь публикации `/aihub/`, ключ `aihub_v2_state` и база `aihub_media_v2` сохранены.

### Без изменений (Фазы 2–4)
- `mockGenerationAdapter`, демо-баланс (`0 фр`), `Lite · превью` / `Ultra · превью`, отключённые `Canvas Pro` и `Cut`.
