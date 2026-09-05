const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  AlignmentType, LevelFormat, HeadingLevel, BorderStyle, WidthType,
  ShadingType, ExternalHyperlink, PageBreak
} = require("docx");

const CW = 9026; // content width A4, 1" margins
const ACCENT = "FF4D6D";
const ACCENT2 = "FF8A3D";
const DARK = "201A1A";
const HEADBG = "2A2222";
const FILLCOL = "FFF3EC";
const ZEBRA = "FBF6F3";

const border = { style: BorderStyle.SINGLE, size: 1, color: "E3D9D3" };
const borders = { top: border, bottom: border, left: border, right: border };
const cellMargins = { top: 70, bottom: 70, left: 110, right: 110 };

function txt(s, opts = {}) { return new TextRun({ text: s, ...opts }); }

function p(children, opts = {}) {
  return new Paragraph({ children: Array.isArray(children) ? children : [txt(children)], ...opts });
}

function headerCell(text, w) {
  return new TableCell({
    borders, width: { size: w, type: WidthType.DXA }, margins: cellMargins,
    shading: { fill: HEADBG, type: ShadingType.CLEAR },
    children: [p([txt(text, { bold: true, color: "FFFFFF", size: 19 })])]
  });
}

function bodyCell(runs, w, opts = {}) {
  return new TableCell({
    borders, width: { size: w, type: WidthType.DXA }, margins: cellMargins,
    shading: opts.fill ? { fill: opts.fill, type: ShadingType.CLEAR } : undefined,
    children: (Array.isArray(runs) ? runs : [runs]).map(r =>
      r instanceof Paragraph ? r : p(Array.isArray(r) ? r : [txt(String(r), { size: 18 })]))
  });
}

// cols: №, Сервис, Назначение, Где взять / RU-доступ, ключ
const COLS = [520, 1760, 2380, 2480, 1886];

function makeTable(rows) {
  const head = new TableRow({
    tableHeader: true,
    children: [
      headerCell("№", COLS[0]),
      headerCell("Сервис / модель", COLS[1]),
      headerCell("Для чего в CaretNeuro", COLS[2]),
      headerCell("Где взять ключ · доступ из РФ", COLS[3]),
      headerCell("API-ключ (впишите)", COLS[4]),
    ]
  });
  const body = rows.map((r, i) => {
    const zebra = i % 2 === 1 ? ZEBRA : undefined;
    const nameRuns = [txt(r.name, { bold: true, size: 18 })];
    if (r.rec) nameRuns.push(txt("  ★", { bold: true, color: ACCENT, size: 18 }));
    return new TableRow({
      children: [
        bodyCell([p([txt(String(i + 1), { size: 18 })], { alignment: AlignmentType.CENTER })], COLS[0], { fill: zebra }),
        bodyCell([p(nameRuns)], COLS[1], { fill: zebra }),
        bodyCell([p([txt(r.use, { size: 18 })])], COLS[2], { fill: zebra }),
        bodyCell([p([txt(r.where, { size: 17 })]), p([txt(r.ru, { size: 16, italics: true, color: r.ruOk ? "1D7A4D" : "9A4A2A" })])], COLS[3], { fill: zebra }),
        bodyCell([p([txt("", { size: 18 })])], COLS[4], { fill: FILLCOL }),
      ]
    });
  });
  return new Table({ width: { size: CW, type: WidthType.DXA }, columnWidths: COLS, rows: [head, ...body] });
}

function h1(t) { return new Paragraph({ heading: HeadingLevel.HEADING_1, children: [txt(t)] }); }
function h2(t) { return new Paragraph({ heading: HeadingLevel.HEADING_2, children: [txt(t)] }); }
function spacer(n = 120) { return new Paragraph({ spacing: { after: n }, children: [txt("")] }); }

function calloutBox(title, lines) {
  const inner = [p([txt(title, { bold: true, color: ACCENT, size: 21 })], { spacing: { after: 60 } })];
  lines.forEach(l => inner.push(new Paragraph({ numbering: { reference: "dots", level: 0 }, children: l.map(x => typeof x === "string" ? txt(x, { size: 19 }) : x) })));
  return new Table({
    width: { size: CW, type: WidthType.DXA }, columnWidths: [CW],
    rows: [new TableRow({ children: [new TableCell({
      borders: { top: { style: BorderStyle.SINGLE, size: 1, color: FILLCOL }, bottom: { style: BorderStyle.SINGLE, size: 1, color: FILLCOL }, left: { style: BorderStyle.SINGLE, size: 24, color: ACCENT }, right: { style: BorderStyle.SINGLE, size: 1, color: FILLCOL } },
      width: { size: CW, type: WidthType.DXA }, margins: { top: 140, bottom: 140, left: 220, right: 200 },
      shading: { fill: FILLCOL, type: ShadingType.CLEAR }, children: inner
    })] })]
  });
}

const doc = new Document({
  numbering: { config: [
    { reference: "dots", levels: [{ level: 0, format: LevelFormat.BULLET, text: "—", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 460, hanging: 280 } } } }] },
  ] },
  styles: {
    default: { document: { run: { font: "Arial", size: 21, color: DARK } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 30, bold: true, font: "Arial", color: DARK },
        paragraph: { spacing: { before: 320, after: 160 }, outlineLevel: 0, border: { bottom: { style: BorderStyle.SINGLE, size: 14, color: ACCENT, space: 6 } } } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 24, bold: true, font: "Arial", color: "6E2E1E" },
        paragraph: { spacing: { before: 220, after: 120 }, outlineLevel: 1 } },
    ]
  },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } },
    children: [
      new Paragraph({ spacing: { after: 40 }, children: [txt("CaretNeuro", { bold: true, size: 56, color: ACCENT }), txt("  ·  AI-студия", { size: 28, color: "9A6A5A" })] }),
      new Paragraph({ spacing: { after: 60 }, children: [txt("Требуемые нейросети и API-ключи", { bold: true, size: 34 })] }),
      new Paragraph({ spacing: { after: 80 }, children: [txt("Документ для заполнения. Впишите ключи в правый столбец «API-ключ» и верните файл. Где удобнее — отметьте, какие сервисы используем, остальные оставьте пустыми. Строки со ★ — рекомендуемый минимум для запуска.", { size: 20, italics: true, color: "6A5A52" })] }),
      new Paragraph({ spacing: { after: 240 }, children: [txt("Каталог моделей синхронизирован с интерфейсом CaretNeuro 01.09.2026. Перед production-запуском проверьте фактическую доступность выбранных моделей у провайдера.", { size: 18, color: "9A6A5A" })] }),

      calloutBox("Минимальный набор для старта MVP (★)", [
        [txt("Агрегатор моделей — ", { bold: true }), txt("fal.ai или Replicate")," — один ключ закрывает и видео, и картинки (FLUX, Kling, Veo, Seedance и др.)."],
        [txt("LLM-оркестратор — ", { bold: true }), txt("Anthropic Claude")," (или ", txt("GigaChat", {}), " для оплаты из РФ) — мозг Supercomputer и Marketing Studio."],
        [txt("Озвучка — ", { bold: true }), txt("ElevenLabs")," (или ", txt("Yandex SpeechKit", {}), " для русского голоса и оплаты из РФ)."],
        [txt("Платежи — ", { bold: true }), txt("ЮKassa")," для приёма оплаты в рублях и подписок."],
        [txt("Вход — ", { bold: true }), txt("VK ID")," (бесплатно) + email-регистрация через ваш SMTP."],
      ]),
      spacer(160),
      new Paragraph({ children: [txt("Почему агрегатор: ", { bold: true, size: 19 }), txt("вместо 10–15 отдельных ключей (и 10–15 платёжных аккаунтов в разных странах) берём 1–2 агрегатора — меньше точек утечки, проще биллинг, быстрее интеграция. Прямые ключи моделей нужны позже — для экономии и эксклюзивных режимов.", { size: 19, color: "5A4A42" })] }),

      new Paragraph({ children: [new PageBreak()] }),

      h1("1. Слой оркестрации — LLM"),
      p([txt("«Мозг» сервиса: разбирает промт пользователя на пайплайн (сценарий → кадры → видео → озвучка → сборка), пишет тексты для Marketing Studio, улучшает промты, ведёт чат-агента.", { size: 19, color: "5A4A42" })], { spacing: { after: 120 } }),
      makeTable([
        { name: "Anthropic Claude (Opus 4.x)", use: "Главный оркестратор Supercomputer и агентов, reasoning.", where: "console.anthropic.com", ru: "Оплата из РФ затруднена — нужна зарубежная карта/посредник.", ruOk: false, rec: true },
        { name: "OpenAI GPT (gpt-4.x)", use: "Альтернатива/резерв оркестратора.", where: "platform.openai.com", ru: "Оплата из РФ затруднена.", ruOk: false },
        { name: "Sber GigaChat", use: "RU-резерв оркестратора, тексты на русском.", where: "developers.sber.ru", ru: "Оплата из РФ — да, 152-ФЗ-дружелюбно.", ruOk: true, rec: true },
        { name: "YandexGPT", use: "RU-резерв, тексты и промты на русском.", where: "yandex.cloud", ru: "Оплата из РФ — да.", ruOk: true },
      ]),

      h1("2. Генерация изображений"),
      makeTable([
        { name: "FLUX.2 (Black Forest Labs)", use: "Фотореализм, точные правки и вариативность качества.", where: "bfl.ai или через fal/Replicate", ru: "Через агрегатор проще.", ruOk: false, rec: true },
        { name: "Nano Banana 2 / Pro", use: "Реалистичная генерация и точные правки по тексту.", where: "Google AI / агрегатор", ru: "Оплата из РФ затруднена.", ruOk: false },
        { name: "Seedream 4.5 / 5.0 Lite (ByteDance)", use: "Чёткие 2K/4K-кадры, персонажи и текст.", where: "через fal / Replicate", ru: "Через агрегатор.", ruOk: false },
        { name: "Stable Diffusion XL / SD3", use: "База, дёшево, тонкая настройка, пресеты.", where: "stability.ai / fal", ru: "Через агрегатор.", ruOk: false },
        { name: "OpenAI GPT Image 2", use: "Генерация и редактирование изображений, 4K и работа с текстом.", where: "platform.openai.com", ru: "Оплата из РФ затруднена.", ruOk: false },
        { name: "Kandinsky (Sber FusionBrain)", use: "RU-генерация, дёшево/бесплатно.", where: "fusionbrain.ai", ru: "Оплата из РФ — да.", ruOk: true },
        { name: "YandexART", use: "RU-генерация изображений.", where: "yandex.cloud", ru: "Оплата из РФ — да.", ruOk: true },
      ]),

      h1("3. Генерация видео"),
      makeTable([
        { name: "Kling 3.x (Kuaishou)", use: "Флагман видео, движение, длинные планы и motion control.", where: "fal / PiAPI / klingai", ru: "PiAPI/агрегатор — оплата проще.", ruOk: false, rec: true },
        { name: "Google Veo 3.1", use: "Видео со звуком, кинематографичность и 4K.", where: "fal / Google", ru: "Оплата из РФ затруднена.", ruOk: false },
        { name: "OpenAI Sora 2", use: "Видео по тексту.", where: "platform.openai.com", ru: "Доступ ограничен.", ruOk: false },
        { name: "Runway Gen-4", use: "Видео + продвинутое редактирование.", where: "dev.runwayml.com", ru: "Оплата из РФ затруднена.", ruOk: false },
        { name: "MiniMax Hailuo 2.3", use: "Видео, выразительная анимация и эмоции.", where: "minimaxi.com / fal", ru: "Через агрегатор проще.", ruOk: false },
        { name: "Seedance 2.0 (ByteDance)", use: "Реалистичное видео, динамичные сцены и референсы.", where: "через fal", ru: "Через агрегатор.", ruOk: false },
        { name: "Luma Dream Machine", use: "Видео, плавные камеры.", where: "lumalabs.ai", ru: "Оплата из РФ затруднена.", ruOk: false },
        { name: "Wan 2.7 (Alibaba)", use: "Видео 1080p со звуком и правками.", where: "fal / Replicate", ru: "Через агрегатор.", ruOk: false },
      ]),

      new Paragraph({ children: [new PageBreak()] }),

      h1("4. Голос, аудио и липсинк"),
      makeTable([
        { name: "ElevenLabs", use: "Озвучка (TTS), клонирование голоса, дубляж.", where: "elevenlabs.io", ru: "Оплата из РФ затруднена.", ruOk: false, rec: true },
        { name: "Yandex SpeechKit", use: "RU TTS/STT, естественный русский голос.", where: "yandex.cloud", ru: "Оплата из РФ — да.", ruOk: true, rec: true },
        { name: "SaluteSpeech (Sber)", use: "RU TTS/STT.", where: "developers.sber.ru", ru: "Оплата из РФ — да.", ruOk: true },
        { name: "Hedra / Kling Avatars", use: "Липсинк-аватары — говорящее лицо по фото+аудио.", where: "hedra.com / fal", ru: "Через агрегатор.", ruOk: false },
      ]),

      h1("5. Агрегаторы моделей (рекомендуется)"),
      p([txt("Один ключ → десятки моделей видео и изображений. Это основа MVP.", { size: 19, color: "5A4A42" })], { spacing: { after: 120 } }),
      makeTable([
        { name: "fal.ai", use: "FLUX, Kling, Veo, Seedance, Wan, Hailuo, SDXL — один ключ.", where: "fal.ai", ru: "Оплата из РФ затруднена (нужна зарубежная карта).", ruOk: false, rec: true },
        { name: "Replicate", use: "Тысячи моделей по одному ключу.", where: "replicate.com", ru: "Оплата из РФ затруднена.", ruOk: false },
        { name: "PiAPI", use: "Kling, Midjourney, Hailuo; гибкая оплата.", where: "piapi.ai", ru: "Оплата иногда проще из РФ.", ruOk: false },
      ]),

      h1("6. Платежи и вход (не нейросети, но ключи нужны)"),
      makeTable([
        { name: "ЮKassa (YooKassa)", use: "Приём оплаты в рублях, рекуррентные подписки.", where: "yookassa.ru", ru: "РФ — да, основной вариант.", ruOk: true, rec: true },
        { name: "CloudPayments / Robokassa", use: "Альтернативный приём платежей.", where: "cloudpayments.ru / robokassa.com", ru: "РФ — да.", ruOk: true },
        { name: "VK ID (OAuth)", use: "Бесплатный вход/регистрация через VK.", where: "id.vk.com · dev.vk.com", ru: "РФ — да, бесплатно.", ruOk: true, rec: true },
        { name: "SMTP / email-сервис", use: "Письма регистрации, подтверждение почты.", where: "ваш SMTP / Unisender / SendSay", ru: "РФ — да.", ruOk: true, rec: true },
      ]),

      new Paragraph({ children: [new PageBreak()] }),

      h1("7. Как ключи хранятся и как их безопасно вернуть"),
      h2("Где ключи будут лежать (никогда не в репозитории)"),
      ...[
        "Все ключи живут в переменных окружения на сервере (.env), который добавлен в .gitignore — в GitHub он НЕ попадает. В репозиторий кладём только .env.example без значений.",
        "В продакшене ключи хранятся в секретах хостинга (Secrets / Environment Variables), а не в коде. На деплое они подставляются автоматически и в сборку не вшиваются.",
        "Запросы к нейросетям идут ТОЛЬКО с сервера (backend-прокси). Браузер пользователя ключей не видит — украсть их с фронтенда нельзя.",
        "Доступ к ключам — у минимального числа лиц. При утечке ключ ротируется (выпускается новый, старый отзывается) — поэтому держим по одному ключу на сервис.",
      ].map(s => new Paragraph({ numbering: { reference: "dots", level: 0 }, children: [txt(s, { size: 19 })], spacing: { after: 60 } })),
      h2("Как вернуть заполненный документ"),
      ...[
        "Не присылайте ключи в открытых чатах/почте, если можно иначе. Лучше — через защищённый канал (личное сообщение в мессенджере с самоудалением, или менеджер секретов).",
        "Если что-то уже «засветилось» — не страшно: после интеграции старые ключи отзываем и выпускаем свежие, которые сразу кладём в секреты.",
        "Достаточно прислать минимальный набор (★), остальное добавим по мере роста.",
      ].map(s => new Paragraph({ numbering: { reference: "dots", level: 0 }, children: [txt(s, { size: 19 })], spacing: { after: 60 } })),
      spacer(200),
      new Paragraph({ children: [txt("Вопросы по любой строке — пишите прямо в комментариях к документу или мне в чат. Я подскажу, что выбрать под бюджет и доступность из РФ.", { size: 19, italics: true, color: "6A5A52" })] }),
    ]
  }]
});

Packer.toBuffer(doc).then(buf => {
  const out = path.resolve(process.argv[2] || path.join(__dirname, "..", "CaretNeuro — Нейросети и API-ключи.docx"));
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, buf);
  console.log("WROTE", out, buf.length, "bytes");
});
