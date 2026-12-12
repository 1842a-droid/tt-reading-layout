import { ensureExtensionsUiReady, extension_settings, showHideExtensionsMenu } from '/scripts/extensions.js';
import { makeKeyboardInteractable } from '/scripts/keyboard.js';
import { CHAT_LAYOUT_CHANGED_EVENT } from '/scripts/power-user.js';
import { Popup, POPUP_RESULT, POPUP_TYPE } from '/scripts/popup.js';
import { saveSettings, saveSettingsDebounced } from '/script.js';
import {
    buildReadingCss, comfortableSettings, normalizePresetName, normalizePresets,
    normalizeSettings, PRESET_NAME_LENGTH, RANGES,
} from './typography.js?v=1.2.5';

const KEY = 'tt-reading-layout';
const ENTRY_ID = 'tt-reading-layout-menu-entry';
const INSET_KEYS = ['leftInset', 'rightInset'];
const PANEL_RANGES = Object.entries(RANGES).flatMap(([key, range]) => {
    const row = { key, range, settingsKeys: [key] };
    if (key !== 'leftInset') return [row];
    return [{ key: 'bothInsets', range: { ...range, label: '左右边距' }, settingsKeys: INSET_KEYS }, row];
});
let entry;
let stylesheet;
let settings;
let presets;
let panelTheme;
let popup;
let layoutTimer;
let hasWeReadCardPadding = false;

function hasWeReadGutter() {
    return Boolean(getComputedStyle(document.documentElement).getPropertyValue('--wx-card-padding-x').trim());
}

function refreshThemeLayout() {
    const next = hasWeReadGutter();
    if (next === hasWeReadCardPadding) return;
    hasWeReadCardPadding = next;
    applyTypography();
}

function applyTypography() {
    const css = buildReadingCss(settings, typeof window.CSSLayerBlockRule === 'function', hasWeReadCardPadding);
    if (stylesheet.textContent === css) return;
    stylesheet.textContent = css;
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => window.dispatchEvent(new Event(CHAT_LAYOUT_CHANGED_EVENT)), 120);
}

function updateSettings(next) {
    settings = normalizeSettings(next);
    applyTypography();
    syncPreferences();
    saveSettingsDebounced();
}

function syncPreferences() {
    extension_settings[KEY] = { ...settings, presets, panelTheme };
}

async function savePresets(next) {
    const previous = presets;
    presets = next;
    syncPreferences();
    try {
        if (await saveSettings() === false) throw new Error('TT 酒馆未能写入阅读方案');
    } catch (error) {
        presets = previous;
        syncPreferences();
        throw error;
    }
}

function makeMetricRow(key, { label, min, max, step, unit }) {
    return `
        <div class="tt-reading-metric">
            <div class="tt-reading-caption">
                <label class="tt-reading-label" for="tt-reading-${key}">${label}</label>
                <label class="tt-reading-follow">
                    <input type="checkbox" aria-label="${label}跟随主题"> 主题
                </label>
                <div class="tt-reading-number">
                    <input class="text_pole" id="tt-reading-${key}" name="${key}" type="number" inputmode="decimal"
                        min="${min}" max="${max}" step="${step}" placeholder="主题" title="${min}–${max} ${unit}">
                    <span aria-hidden="true">${unit}</span>
                </div>
            </div>
            <input type="range" min="${min}" max="${max}" step="${step}" aria-label="调整${label}">
        </div>`;
}

function enableFineDragging(slider, { min, max }) {
    const dragSpeed = 0.72;
    const valueSpan = max - min;
    let drag;

    function moveSlider(value) {
        const previous = slider.valueAsNumber;
        slider.valueAsNumber = Math.max(min, Math.min(max, value));
        if (slider.valueAsNumber !== previous) slider.dispatchEvent(new Event('input', { bubbles: true }));
    }

    slider.addEventListener('pointerdown', event => {
        if (!event.isPrimary || event.button !== 0 || slider.matches(':disabled')) return;
        event.preventDefault();
        slider.focus({ preventScroll: true });
        const bounds = slider.getBoundingClientRect();
        const thumbSize = parseFloat(getComputedStyle(slider).getPropertyValue('--tt-reading-thumb-size'));
        const inset = Number.isFinite(thumbSize) ? thumbSize / 2 : 5;
        drag = {
            id: event.pointerId,
            startX: event.clientX,
            startValue: slider.valueAsNumber,
            trackStart: bounds.left + inset,
            trackWidth: Math.max(1, bounds.width - 2 * inset),
            moved: false,
        };
        slider.setPointerCapture(event.pointerId);
    });
    slider.addEventListener('pointermove', event => {
        if (drag?.id !== event.pointerId) return;
        const delta = event.clientX - drag.startX;
        if (!drag.moved && Math.abs(delta) < 3) return;
        drag.moved = true;
        moveSlider(drag.startValue + delta * dragSpeed * valueSpan / drag.trackWidth);
    });
    slider.addEventListener('pointerup', event => {
        if (drag?.id !== event.pointerId || drag.moved) return;
        // Tap anywhere on the rail for a direct adjustment. A tap on the handle leaves it in place.
        const offset = event.clientX - drag.trackStart;
        const thumbOffset = (drag.startValue - min) / valueSpan * drag.trackWidth;
        if (Math.abs(offset - thumbOffset) > 10) moveSlider(min + offset * valueSpan / drag.trackWidth);
    });
    slider.addEventListener('lostpointercapture', event => {
        if (drag?.id === event.pointerId) drag = undefined;
    });
}

function createPanel() {
    const panel = document.createElement('section');
    panel.className = 'tt-reading-layout-panel';
    panel.innerHTML = `
        <div class="tt-reading-top">
            <header class="tt-reading-header">
                <h3 id="tt-reading-layout-title"><i class="fa-solid fa-book-open" aria-hidden="true"></i> 阅读排版</h3>
                <div class="tt-reading-modes" role="group" aria-label="面板日夜模式">
                    <button type="button" class="tt-reading-mode" data-mode="day" aria-label="日间模式" title="日间模式">
                        <i class="fa-solid fa-sun" aria-hidden="true"></i>
                    </button>
                    <button type="button" class="tt-reading-mode" data-mode="night" aria-label="夜间模式" title="夜间模式">
                        <i class="fa-solid fa-moon" aria-hidden="true"></i>
                    </button>
                </div>
            </header>
            <div class="tt-reading-tabs" role="tablist" aria-label="阅读排版页面">
                <button type="button" id="tt-reading-layout-tab" role="tab" data-page="layout"
                    aria-controls="tt-reading-page-layout" aria-selected="true">排版</button>
                <button type="button" id="tt-reading-presets-tab" role="tab" data-page="presets"
                    aria-controls="tt-reading-page-presets" aria-selected="false" tabindex="-1">方案</button>
            </div>
        </div>
        <div class="tt-reading-page" id="tt-reading-page-layout" role="tabpanel" aria-labelledby="tt-reading-layout-tab">
            <div class="tt-reading-card">
                <label class="tt-reading-toggle">
                    <span>启用排版</span><input type="checkbox" name="enabled" role="switch">
                </label>
            </div>
            <fieldset class="tt-reading-card tt-reading-controls" aria-labelledby="tt-reading-controls-title">
                <h4 id="tt-reading-controls-title" class="tt-reading-card-title">正文排版</h4>
                <label class="tt-reading-row">
                    <span class="tt-reading-label">字体</span>
                    <select name="font">
                        <option value="theme">跟随主题</option>
                        <option value="sans">系统黑体</option>
                        <option value="serif">宋体 / 衬线</option>
                        <option value="kai">楷体</option>
                        <option value="custom">本机字体</option>
                    </select>
                </label>
                <label class="tt-reading-row tt-reading-custom-font" hidden>
                    <span class="tt-reading-label">字体名称</span>
                    <input class="text_pole" name="customFont" type="text" maxlength="100" placeholder="例如：思源宋体" autocomplete="off">
                </label>
                ${PANEL_RANGES.map(({ key, range }) => makeMetricRow(key, range)).join('')}
                <label class="tt-reading-row">
                    <span class="tt-reading-label">首行缩进</span>
                    <select name="indent">
                        <option value="theme">跟随主题</option>
                        <option value="none">不缩进</option>
                        <option value="two">空两个汉字</option>
                    </select>
                </label>
                <label class="tt-reading-row">
                    <span class="tt-reading-label">正文对齐</span>
                    <select name="alignment">
                        <option value="theme">跟随主题</option>
                        <option value="start">左对齐</option>
                        <option value="justify">两端对齐</option>
                    </select>
                </label>
            </fieldset>
            <div class="tt-reading-actions">
                <button type="button" class="menu_button" data-action="comfortable">舒适排版</button>
                <button type="button" class="menu_button" data-action="reset">全部跟随主题</button>
            </div>
            <figure class="tt-reading-card tt-reading-preview">
                <figcaption class="tt-reading-card-title">即时预览</figcaption>
                <div id="tt-reading-layout-preview">
                    <p>雨落在窗台上。她翻过一页书，听见楼下有人把自行车推过积水的石板路。</p>
                    <p><q>今晚就读到这里吧。</q>她夹好书签，伸手关了灯。</p>
                </div>
            </figure>
        </div>
        <div class="tt-reading-page" id="tt-reading-page-presets" role="tabpanel" aria-labelledby="tt-reading-presets-tab" hidden>
            <section class="tt-reading-card tt-reading-presets" aria-labelledby="tt-reading-presets-title">
                <h4 id="tt-reading-presets-title" class="tt-reading-card-title">排版方案</h4>
                <select aria-label="已保存的排版方案"></select>
                <div class="tt-reading-actions">
                    <button type="button" class="menu_button" data-action="save">保存当前方案</button>
                    <button type="button" class="menu_button" data-action="apply">应用</button>
                    <button type="button" class="menu_button" data-action="delete">删除</button>
                </div>
            </section>
        </div>
    `;

    const control = name => panel.querySelector(`[name="${name}"]`);
    const fieldset = panel.querySelector('fieldset');
    const customLabel = panel.querySelector('.tt-reading-custom-font');
    const presetSelect = panel.querySelector('.tt-reading-presets select');
    const action = name => panel.querySelector(`button[data-action="${name}"]`);
    const modeButtons = panel.querySelectorAll('button[data-mode]');
    const tabs = [...panel.querySelectorAll('[role="tab"]')];

    function showPage(activeTab) {
        for (const tab of tabs) {
            const selected = tab === activeTab;
            tab.setAttribute('aria-selected', String(selected));
            tab.tabIndex = selected ? 0 : -1;
            panel.querySelector(`#tt-reading-page-${tab.dataset.page}`).hidden = !selected;
        }
    }

    for (const tab of tabs) {
        tab.addEventListener('click', () => showPage(tab));
        tab.addEventListener('keydown', event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            let target = tabs.find(other => other !== tab);
            if (event.key === 'Home') target = tabs[0];
            if (event.key === 'End') target = tabs.at(-1);
            showPage(target);
            target.focus();
        });
    }

    let editingPresets = false;
    const metrics = PANEL_RANGES.map(({ key, range, settingsKeys }) => {
        const number = control(key);
        const row = number.closest('.tt-reading-metric');
        return {
            range, settingsKeys, number,
            slider: row.querySelector('input[type="range"]'),
            follow: row.querySelector('input[type="checkbox"]'),
        };
    });

    function syncMetric({ range, settingsKeys, number, slider, follow }, typing = false) {
        const [first, second = first] = settingsKeys.map(key => settings[key]);
        const mixed = first !== second;
        follow.checked = !mixed && first === null;
        follow.indeterminate = mixed;
        slider.value = ((first ?? range.defaultValue) + (second ?? range.defaultValue)) / 2;
        const progress = (slider.valueAsNumber - range.min) / (range.max - range.min) * 100;
        slider.style.setProperty('--tt-reading-range-progress', `${progress}%`);
        const valueText = first === null ? '跟随主题' : `${first}${range.unit}`;
        slider.setAttribute('aria-valuetext', mixed ? '左右边距设置不同' : valueText);
        number.placeholder = mixed ? '不同' : '主题';
        if (!typing) number.value = mixed ? '' : (first ?? '');
    }

    function syncControls() {
        control('enabled').checked = settings.enabled;
        fieldset.disabled = !settings.enabled;
        for (const key of ['font', 'customFont', 'indent', 'alignment']) control(key).value = settings[key];
        customLabel.hidden = settings.font !== 'custom';
        for (const metric of metrics) syncMetric(metric);
    }

    function syncPanelTheme() {
        const dialog = panel.closest('dialog');
        if (dialog) dialog.dataset.panelTheme = panelTheme;
        for (const button of modeButtons) {
            button.setAttribute('aria-pressed', String(panelTheme === button.dataset.mode));
        }
    }

    for (const button of modeButtons) {
        button.addEventListener('click', () => {
            if (panelTheme === button.dataset.mode) return;
            panelTheme = button.dataset.mode;
            syncPanelTheme();
            syncPreferences();
            saveSettingsDebounced();
        });
    }

    for (const key of ['enabled', 'font', 'customFont', 'indent', 'alignment']) {
        const input = control(key);
        input.addEventListener('input', () => {
            const value = key === 'enabled' ? input.checked : input.value;
            updateSettings({ ...settings, [key]: value });
            // Keep the caret in place while typing a font name.
            if (key !== 'customFont') syncControls();
        });
    }

    for (const metric of metrics) {
        const { range, settingsKeys, number, slider, follow } = metric;
        const isInset = settingsKeys.some(key => INSET_KEYS.includes(key));
        const related = metrics.filter(other => other.settingsKeys.some(key => settingsKeys.includes(key)));
        function setValue(value, typing = false) {
            if (settingsKeys.some(key => settings[key] !== value)) {
                const values = Object.fromEntries(settingsKeys.map(key => [key, value]));
                updateSettings({ ...settings, ...values });
            }
            for (const other of related) syncMetric(other, other === metric && typing);
        }
        slider.addEventListener('input', () => setValue(slider.valueAsNumber));
        enableFineDragging(slider, range);
        follow.addEventListener('change', () => setValue(follow.checked ? null : range.defaultValue));
        number.addEventListener('input', () => {
            if (isInset && number.validity.rangeOverflow) {
                setValue(range.max);
                return;
            }
            if (number.validity.valid && Number.isFinite(number.valueAsNumber)) setValue(number.valueAsNumber, true);
        });
        number.addEventListener('blur', () => {
            if (Number.isFinite(number.valueAsNumber)) setValue(number.valueAsNumber);
            else syncMetric(metric);
        });
        number.addEventListener('keydown', event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            event.stopPropagation();
            number.blur();
        });
    }

    function syncPresetActions() {
        presetSelect.disabled = editingPresets;
        action('save').disabled = editingPresets;
        action('apply').disabled = editingPresets || !presetSelect.value;
        action('delete').disabled = editingPresets || !presetSelect.value;
    }

    function showPresets(selected = '') {
        const placeholder = new Option(presets.length ? '选择已保存的方案' : '暂无已保存的方案', '');
        presetSelect.replaceChildren(placeholder, ...presets.map(preset => new Option(preset.name, preset.name)));
        presetSelect.value = selected;
        syncPresetActions();
    }

    const presetActions = {
        apply() {
            const preset = presets.find(item => item.name === presetSelect.value);
            if (!preset) return;
            updateSettings({ ...preset.settings, enabled: settings.enabled });
            syncControls();
        },
        async save() {
            const input = await Popup.show.input('保存排版方案', '输入方案名称。使用已有名称可覆盖原方案。', presetSelect.value, {
                okButton: '保存',
                cancelButton: '取消',
                onOpen: dialog => { dialog.mainInput.maxLength = PRESET_NAME_LENGTH; },
            });
            if (input === null) return;
            const name = normalizePresetName(input);
            if (!name) {
                window.toastr?.warning?.('请输入方案名称');
                return;
            }
            const index = presets.findIndex(item => item.name === name);
            if (index !== -1) {
                const result = await Popup.show.confirm('覆盖同名方案', '用当前排版替换已保存的方案？');
                if (result !== POPUP_RESULT.AFFIRMATIVE) return;
            }
            const next = [...presets];
            next[index === -1 ? next.length : index] = { name, settings: { ...settings } };
            await savePresets(next);
            showPresets(name);
        },
        async delete() {
            const name = presetSelect.value;
            if (!name) return;
            const result = await Popup.show.confirm('删除排版方案', '确定删除选中的排版方案？');
            if (result !== POPUP_RESULT.AFFIRMATIVE) return;
            await savePresets(presets.filter(item => item.name !== name));
            showPresets();
        },
        comfortable() {
            updateSettings({
                ...comfortableSettings(),
                customFont: settings.customFont,
                leftInset: settings.leftInset,
                rightInset: settings.rightInset,
            });
            syncControls();
        },
        reset() {
            updateSettings({ ...normalizeSettings(), enabled: settings.enabled });
            syncControls();
        },
    };

    presetSelect.addEventListener('change', syncPresetActions);
    for (const [name, run] of Object.entries(presetActions)) {
        action(name).addEventListener('click', async () => {
            const editsPresets = name === 'save' || name === 'delete';
            if (editsPresets) {
                editingPresets = true;
                syncPresetActions();
            }
            try {
                await run();
            } catch (error) {
                console.error('[阅读排版]', error);
                window.toastr?.error?.(editsPresets ? '无法保存阅读方案' : '阅读排版操作失败');
            } finally {
                if (editsPresets) {
                    editingPresets = false;
                    syncPresetActions();
                }
            }
        });
    }
    syncPanelTheme();
    syncControls();
    showPresets();
    return panel;
}

async function openPanel() {
    if (popup) return;
    const panel = createPanel();
    popup = new Popup(panel, POPUP_TYPE.TEXT, '', {
        okButton: '完成',
        leftAlign: true,
        allowVerticalScrolling: true,
    });
    popup.dlg.classList.add('tt-reading-layout-popup');
    popup.dlg.id = 'tt-reading-layout-dialog';
    popup.dlg.dataset.panelTheme = panelTheme;
    popup.dlg.setAttribute('aria-labelledby', 'tt-reading-layout-title');
    try {
        await popup.show();
    } finally {
        popup = undefined;
    }
}

export async function activate() {
    await ensureExtensionsUiReady();
    if (entry?.isConnected) return;
    const menu = document.getElementById('extensionsMenu');
    if (!menu) throw new Error('阅读排版无法找到魔法棒菜单');
    const saved = extension_settings[KEY];
    settings = normalizeSettings(saved);
    presets = normalizePresets(saved?.presets);
    panelTheme = (saved?.panelTheme ?? saved?.colorMode) === 'day' ? 'day' : 'night';
    stylesheet = document.createElement('style');
    stylesheet.id = 'tt-reading-layout-overrides';
    document.head.append(stylesheet);
    hasWeReadCardPadding = hasWeReadGutter();
    applyTypography();
    window.addEventListener(CHAT_LAYOUT_CHANGED_EVENT, refreshThemeLayout);

    entry = document.createElement('div');
    entry.id = ENTRY_ID;
    entry.className = 'list-group-item flex-container flexGap5';
    entry.setAttribute('role', 'button');
    entry.setAttribute('aria-haspopup', 'dialog');
    makeKeyboardInteractable(entry);
    const icon = document.createElement('div');
    icon.className = 'fa-solid fa-book-open extensionsMenuExtensionButton';
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = '阅读排版';
    entry.append(icon, label);
    entry.addEventListener('click', () => {
        openPanel().catch(error => {
            console.error('[阅读排版]', error);
            window.toastr?.error?.('阅读排版面板打开失败');
        });
    });
    menu.append(entry);
    showHideExtensionsMenu();
}

export async function deactivate() {
    if (popup) await popup.completeCancelled();
    clearTimeout(layoutTimer);
    window.removeEventListener(CHAT_LAYOUT_CHANGED_EVENT, refreshThemeLayout);
    stylesheet?.remove();
    entry?.remove();
    window.dispatchEvent(new Event(CHAT_LAYOUT_CHANGED_EVENT));
    showHideExtensionsMenu();
}
