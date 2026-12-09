import { ensureExtensionsUiReady, extension_settings, showHideExtensionsMenu } from '/scripts/extensions.js';
import { CHAT_LAYOUT_CHANGED_EVENT } from '/scripts/power-user.js';
import { Popup, POPUP_TYPE } from '/scripts/popup.js';
import { saveSettingsDebounced } from '/script.js';
import { buildReadingCss, comfortableSettings, normalizeSettings, RANGES } from './typography.js';

const KEY = 'tt-reading-layout';
const ENTRY_ID = 'tt-reading-layout-menu-entry';
let entry;
let stylesheet;
let settings;
let popup;
let layoutTimer;

function applyTypography() {
    const css = buildReadingCss(settings, typeof window.CSSLayerBlockRule === 'function');
    if (stylesheet.textContent === css) return;
    stylesheet.textContent = css;
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => window.dispatchEvent(new Event(CHAT_LAYOUT_CHANGED_EVENT)), 120);
}

function updateSettings(next) {
    settings = normalizeSettings(next);
    extension_settings[KEY] = settings;
    applyTypography();
    saveSettingsDebounced();
}

function makeSlider(key, { label, defaultValue, min, max, step }) {
    return `
        <div class="tt-reading-slider">
            <label class="tt-reading-field-label" for="tt-reading-${key}">${label}</label>
            <output data-value-for="${key}" for="tt-reading-${key}"></output>
            <label class="tt-reading-override">
                <input type="checkbox" data-override="${key}" aria-label="自定义${label}"> 自定义
            </label>
            <input id="tt-reading-${key}" type="range" name="${key}" min="${min}" max="${max}" step="${step}" value="${defaultValue}">
        </div>`;
}

function createPanel() {
    const panel = document.createElement('section');
    panel.className = 'tt-reading-layout-panel';
    panel.innerHTML = `
        <header class="tt-reading-header">
            <h3 id="tt-reading-layout-title">阅读排版</h3>
            <label class="tt-reading-override"><input type="checkbox" name="enabled"> 启用</label>
        </header>
        <fieldset class="tt-reading-controls">
            <label class="tt-reading-select">
                字体
                <select name="font">
                    <option value="theme">跟随主题</option>
                    <option value="sans">系统黑体</option>
                    <option value="serif">宋体 / 衬线</option>
                    <option value="kai">楷体</option>
                    <option value="custom">本机字体</option>
                </select>
            </label>
            <label class="tt-reading-select tt-reading-custom-font" hidden>
                本机字体名称
                <input class="text_pole" name="customFont" type="text" maxlength="100" placeholder="例如：思源宋体" autocomplete="off">
            </label>
            <div class="tt-reading-sliders">
                ${Object.entries(RANGES).map(([key, range]) => makeSlider(key, range)).join('')}
            </div>
            <div class="tt-reading-options">
                <label class="tt-reading-select">
                    首行缩进
                    <select name="indent">
                        <option value="theme">跟随主题</option>
                        <option value="none">不缩进</option>
                        <option value="two">空两个汉字</option>
                    </select>
                </label>
                <label class="tt-reading-select">
                    正文对齐
                    <select name="alignment">
                        <option value="theme">跟随主题</option>
                        <option value="start">左对齐</option>
                        <option value="justify">两端对齐</option>
                    </select>
                </label>
            </div>
        </fieldset>
        <div class="tt-reading-actions">
            <button type="button" class="menu_button" data-action="comfortable">舒适排版</button>
            <button type="button" class="menu_button" data-action="reset">全部跟随主题</button>
        </div>
        <figure class="tt-reading-preview">
            <figcaption>即时预览</figcaption>
            <div id="tt-reading-layout-preview">
                <p>雨落在窗台上。她翻过一页书，听见楼下有人把自行车推过积水的石板路。</p>
                <p><q>今晚就读到这里吧。</q>她夹好书签，伸手关了灯。</p>
            </div>
        </figure>`;

    const control = name => panel.querySelector(`[name="${name}"]`);
    const fieldset = panel.querySelector('fieldset');
    const customLabel = panel.querySelector('.tt-reading-custom-font');
    const readouts = Object.entries(RANGES).map(([key, range]) => ({
        key,
        range,
        slider: control(key),
        override: panel.querySelector(`[data-override="${key}"]`),
        output: panel.querySelector(`[data-value-for="${key}"]`),
    }));

    function syncControls() {
        control('enabled').checked = settings.enabled;
        fieldset.disabled = !settings.enabled;
        for (const key of ['font', 'customFont', 'indent', 'alignment']) control(key).value = settings[key];
        customLabel.hidden = settings.font !== 'custom';
        for (const { key, range, slider, override, output } of readouts) {
            const value = settings[key];
            override.checked = value !== null;
            slider.disabled = value === null;
            slider.value = value ?? range.defaultValue;
            const display = value === null ? '跟随主题' : `${value}${range.unit}`;
            output.value = display;
            slider.setAttribute('aria-valuetext', display);
        }
    }

    panel.addEventListener('input', event => {
        const input = event.target;
        const overrideKey = input.dataset.override;
        if (input === control('customFont')) {
            // Leave the typed text visible so spaces can be entered inside a font name.
            updateSettings({ ...settings, customFont: input.value });
            return;
        }
        if (overrideKey) {
            const value = input.checked ? Number(control(overrideKey).value) : null;
            updateSettings({ ...settings, [overrideKey]: value });
        } else {
            let value = input.value;
            if (input.type === 'checkbox') value = input.checked;
            if (input.type === 'range') value = input.valueAsNumber;
            updateSettings({ ...settings, [input.name]: value });
        }
        syncControls();
    });

    panel.addEventListener('click', event => {
        const action = event.target.closest('button[data-action]')?.dataset.action;
        if (!action) return;
        if (action === 'comfortable') {
            updateSettings({ ...comfortableSettings(), customFont: settings.customFont });
        } else {
            updateSettings({ ...normalizeSettings(), enabled: settings.enabled });
        }
        syncControls();
    });

    syncControls();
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
    settings = normalizeSettings(extension_settings[KEY]);
    stylesheet = document.createElement('style');
    stylesheet.id = 'tt-reading-layout-overrides';
    document.head.append(stylesheet);
    applyTypography();

    entry = document.createElement('button');
    entry.type = 'button';
    entry.id = ENTRY_ID;
    entry.className = 'list-group-item flex-container flexGap5';
    const icon = document.createElement('i');
    icon.className = 'fa-fw fa-solid fa-book-open extensionsMenuExtensionButton';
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
    stylesheet?.remove();
    entry?.remove();
    window.dispatchEvent(new Event(CHAT_LAYOUT_CHANGED_EVENT));
    showHideExtensionsMenu();
}
