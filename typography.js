export const FONT_STACKS = {
    sans: 'system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
    serif: '"Songti SC", "SimSun", "Noto Serif CJK SC", "Noto Serif SC", serif',
    kai: '"Kaiti SC", "KaiTi", "STKaiti", "Noto Serif CJK SC", serif',
};

export const RANGES = {
    fontSize: { label: '字号', defaultValue: 17, min: 12, max: 36, step: 0.1, unit: 'px' },
    letterSpacing: { label: '字间距', defaultValue: 0, min: -1, max: 4, step: 0.01, unit: 'px' },
    lineHeight: { label: '行距', defaultValue: 1.8, min: 1.2, max: 2.6, step: 0.01, unit: '倍' },
    paragraphGap: { label: '段间距', defaultValue: 12, min: 0, max: 36, step: 0.1, unit: 'px' },
    leftInset: { label: '左边距', defaultValue: 12, min: 0, max: 120, step: 1, unit: 'px' },
    rightInset: { label: '右边距', defaultValue: 12, min: 0, max: 120, step: 1, unit: 'px' },
};

const BASE = {
    enabled: true,
    font: 'theme',
    customFont: '',
    fontSize: null,
    letterSpacing: null,
    lineHeight: null,
    paragraphGap: null,
    leftInset: null,
    rightInset: null,
    indent: 'theme',
    alignment: 'theme',
};

export function normalizeSettings(raw = {}) {
    const settings = { ...BASE };
    settings.enabled = raw?.enabled !== false;
    if (typeof raw?.font === 'string' && (raw.font === 'custom' || Object.hasOwn(FONT_STACKS, raw.font))) {
        settings.font = raw.font;
    }
    if (typeof raw?.customFont === 'string') {
        settings.customFont = raw.customFont.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 100);
    }
    if (['none', 'two'].includes(raw?.indent)) settings.indent = raw.indent;
    if (['start', 'justify'].includes(raw?.alignment)) settings.alignment = raw.alignment;

    for (const [key, range] of Object.entries(RANGES)) {
        const value = raw?.[key];
        if (!Number.isFinite(value)) continue;
        const bounded = Math.min(range.max, Math.max(range.min, value));
        settings[key] = Number((Math.round(bounded / range.step) * range.step).toFixed(2));
    }
    return settings;
}

export function comfortableSettings() {
    return {
        ...BASE,
        font: 'sans',
        fontSize: RANGES.fontSize.defaultValue,
        letterSpacing: 0.2,
        lineHeight: RANGES.lineHeight.defaultValue,
        paragraphGap: RANGES.paragraphGap.defaultValue,
        indent: 'two',
        alignment: 'start',
    };
}

export const PRESET_NAME_LENGTH = 40;

export function normalizePresetName(name) {
    return typeof name === 'string' ? name.trim().slice(0, PRESET_NAME_LENGTH) : '';
}

export function normalizePresets(raw) {
    if (!Array.isArray(raw)) return [];
    const names = new Set();
    const presets = [];
    for (const item of raw) {
        const name = normalizePresetName(item?.name);
        if (!name || names.has(name) || !item?.settings || typeof item.settings !== 'object') continue;
        names.add(name);
        presets.push({ name, settings: normalizeSettings(item.settings) });
    }
    return presets;
}

const MESSAGE_ROW = '#chat .mes[mesid]:not([is_system="true"])';
const MESSAGE = `${MESSAGE_ROW} .mes_text`;
const MESSAGE_BLOCK = `${MESSAGE_ROW} > .mes_block`;
const PREVIEW = '#tt-reading-layout-preview';
const HEADINGS = 'h1, h2, h3, h4, h5, h6';
const TEXT = 'p, div, span, li, blockquote, q, a, b, strong, i, em, u, s, del, mark';
const WIDGETS = 'pre, code, table, details, figure, svg, iframe, form, button, [role="button"], [contenteditable], .fa, .fa-solid, .fa-regular, .fa-brands';

function prose(root, elements, exclusions = WIDGETS) {
    return `${root} :is(${elements}):not(:is(${exclusions}, :is(${exclusions}) *))`;
}

export function buildReadingCss(settings, useLayer, hasWeReadCardPadding = false) {
    if (!settings.enabled) return '';
    const roots = [MESSAGE, PREVIEW];
    const text = roots.map(root => prose(root, `${TEXT}, ${HEADINGS}`));
    const bodyText = roots.map(root => prose(root, TEXT, `${WIDGETS}, ${HEADINGS}`));
    const blocks = roots.map(root => prose(root, 'p, div, li, blockquote'));
    const paragraphs = roots.map(root => prose(root, 'p'));
    const indented = roots.map(root => prose(root, 'p', `${WIDGETS}, ul, ol, blockquote`));
    const rules = [];
    function add(selectors, declarations) {
        rules.push(`${selectors.join(',\n')} { ${declarations} }`);
    }

    let font = FONT_STACKS[settings.font];
    if (settings.font === 'custom' && settings.customFont) {
        const quotedName = settings.customFont.replace(/[\\"]/g, '\\$&');
        font = `"${quotedName}", ${FONT_STACKS.sans}`;
    }
    if (font) {
        add(roots, `font-family: ${font} !important;`);
        add(text, 'font-family: inherit !important;');
    }
    if (settings.fontSize !== null) {
        add(roots, `font-size: ${settings.fontSize}px !important;`);
        add(bodyText, 'font-size: inherit !important;');
    }
    if (settings.letterSpacing !== null) {
        add([...roots, ...text], `letter-spacing: ${settings.letterSpacing}px !important;`);
    }
    if (settings.lineHeight !== null) {
        add([...roots, ...text], `line-height: ${settings.lineHeight} !important;`);
    }
    if (settings.paragraphGap !== null) {
        add(paragraphs, 'margin-block: 0 !important;');
        add(roots.map(root => prose(root, 'p + p')), `margin-block-start: ${settings.paragraphGap}px !important;`);
    }
    const explicitLeft = settings.leftInset !== null;
    const explicitRight = settings.rightInset !== null;
    if (explicitLeft || explicitRight) {
        add(roots, 'box-sizing: border-box !important;');
        if (hasWeReadCardPadding) {
            // The card owns this padding. Extend only its reading surface into the selected sides.
            const gutter = 'var(--wx-card-padding-x)';
            const sides = Number(explicitLeft) + Number(explicitRight);
            const body = `${MESSAGE_BLOCK} > .mes_text`;
            add([MESSAGE_BLOCK], 'overflow: visible !important;');
            add([body], `width: calc(100% + ${gutter} * ${sides}) !important; max-width: none !important;`);
            if (explicitLeft) add([body], `margin-left: calc(-1 * ${gutter}) !important;`);
            if (explicitRight) add([body], `margin-right: calc(-1 * ${gutter}) !important;`);
        }
    }
    if (explicitLeft) {
        add(roots, `padding-left: ${settings.leftInset}px !important;`);
    }
    if (explicitRight) {
        add(roots, `padding-right: ${settings.rightInset}px !important;`);
    }
    if (settings.indent !== 'theme') {
        const indent = settings.indent === 'two' ? '2em' : '0';
        add(roots, 'text-indent: 0 !important;');
        add(indented, `text-indent: ${indent} !important;`);
        // Markdown may wrap an image or a rendered card in its own paragraph.
        const media = indented.map(selector => `${selector}:has(> :is(img, picture, iframe, video, audio, svg):only-child)`);
        rules.push(`@supports selector(:has(*)) { ${media.join(',\n')} { text-indent: 0 !important; } }`);
    }
    if (settings.alignment !== 'theme') {
        add([...roots, ...blocks], `text-align: ${settings.alignment} !important;`);
    }
    if (!rules.length) return '';
    const css = rules.join('\n');
    // Important declarations in a layer outrank unlayered important theme rules.
    return useLayer ? `@layer tt-reading-layout {\n${css}\n}` : css;
}
