# PROJECT_STATE.md — Фактическое состояние проекта AIHub

- **Дата обновления:** 2026-12-03 (Этап 01.2 — Organic Glow & macOS Motion)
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
| Стили и свет | CSS-токены (`src/styles/tokens.css`, `global.css`, `luminous.css`) + движок органического шумового света `src/utils/organicGlow.ts` (`rAF`, 5 источников света + 2 каустики, 0 перерисовок React) |
| Motion-система | `motion/react` + единые macOS-токены (`src/utils/motion.ts`) и направленное раскрытие поповеров (`calcPopoverPosition` с `transformOrigin`) |
| Управление состоянием | Zustand 5 + `persist` поверх `safeLocalStorage` (`src/store/safeStorage.ts`, ключ `aihub_v2_state`) |
| Медиахранилище | IndexedDB (`src/services/mediaStorage.ts`, БД `aihub_media_v2` / objectStore `blobs`) с фолбэком в `Map` |
| Тестирование и CI | Vitest 3 + Testing Library (4 файла, 23 теста), Playwright E2E (7 разрешений + Stage 01.2 регрессии), 6 сценариев видеозаписи в `docs/stage01.2-artifacts/`, обязательный E2E-гейт в `.github/workflows/deploy-pages.yml` |
| Backend / БД / AI API | **Отсутствует** (генерация работает через явно обозначенный тестовый адаптер `mockGenerationAdapter`) |

---

## 2. Матрица функциональности этапа 01.2

### Реально работает (клиентский SPA-прототип)
- **Органический `LuminousFrame 2.0`:** апериодический C²-шум по `requestAnimationFrame` без React re-render, 5 независимых цветовых источников (голубой, ледяной, белый, тонкий сиреневый, церулеан) и 2 каустики, 3 пресета (`Воздушный` / `Стекло` / `Насыщенный`), пауза по `prefers-reduced-motion` / невидимой вкладке / вне экрана.
- **Единый `PromptComposer`:** цельная стеклянная поверхность без разделителя, кроссфейд примеров в placeholder, встроенная панель прикрепления медиа, усиление общего свечения через `:focus-within` без синей рамки вокруг textarea.
- **Системные macOS-анимации и микровзаимодействия:** единые spring-токены (`MAC_SPRING_WINDOW`, `MAC_SPRING_POPOVER`, `MAC_SPRING_MICRO`, `MAC_SPRING_PRESS`), `layoutId`-пилюли, направленное появление поповеров/меню из триггера, бесшовное оптическое проявление результата генерации.
- **Стабильность хранения и UX (`V2-001`–`V2-012`):** IndexedDB для вложений, `safeLocalStorage`, изоляция черновиков по проектам, `ConfirmDialog`, `useFocusTrap`, послойный `Escape`, 7 проверенных разрешений (`1920×1080` – `320×568`).

### Демонстрационные механики и открытые задачи Фаз 2–4
- Без изменений относительно этапа 01.1: `mockGenerationAdapter`, локальный баланс (`0 фр`), `Lite · превью` / `Ultra · превью`, отключённые `Canvas Pro` и `Cut`; серверный backend, БД, auth и реальные AI API запланированы на Фазы 2–4.
