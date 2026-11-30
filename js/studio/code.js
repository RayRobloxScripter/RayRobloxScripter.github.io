// The script editor: line numbers, tab key, syntax check as you type, an Output console and Script Help.
import { el, esc } from '../core/ui.js';
import { API_DOC } from '../scripting/sandbox.js';
import { scriptHelpPanel } from '../scripting/script-help.js';
import * as S from '../core/settings-store.js';

export function codePanel(host, { get, set, onChange }) {
  host.innerHTML = `<div class="rtabs"><button class="on" data-t="code">Script</button><button data-t="help">Script Help</button><button data-t="api">API</button><button class="copy-btn" id="cCopy" title="Copy this script">📋 Copy</button></div>
    <div class="code-wrap" id="cCode"><div class="code" style="font-size:${S.get('codeSize')}px"><div class="gutter" id="cGut">1</div><textarea id="cTa" spellcheck="false" autocapitalize="off" autocomplete="off" aria-label="Room script"></textarea></div>
      <div class="output" id="cOut"><div class="info">Output — errors and print() appear here. Press ▶ Test to run your room.</div></div></div>
    <div id="cHelp" class="hide" style="display:flex;flex-direction:column;flex:1;min-height:0"></div>
    <div id="cApi" class="hide panel-body" style="flex:1;overflow:auto;white-space:pre-wrap;font:13px/1.7 ui-monospace,monospace;padding:1.2rem 1.6rem">${esc(API_DOC)}</div>`;
  const ta = host.querySelector('#cTa'), gut = host.querySelector('#cGut'), out = host.querySelector('#cOut');
  ta.value = get();
  const lines = () => { const n = ta.value.split('\n').length; gut.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); };
  let timer, lastErr = '';
  const check = () => {
    try { new (async () => {}).constructor('game', 'print', 'vec', ta.value); lastErr = ''; host.querySelector('.syntax-err')?.remove(); }
    catch (e) { lastErr = e.message; let s = host.querySelector('.syntax-err'); if (!s) { s = el('div', { class: 'err syntax-err' }); out.prepend(s); } s.textContent = '⚠ ' + e.message; }
  };
  ta.oninput = () => { lines(); set(ta.value); onChange?.(); clearTimeout(timer); timer = setTimeout(check, 500); };
  ta.onscroll = () => { gut.scrollTop = ta.scrollTop; };
  ta.onkeydown = e => {
    if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('  ', s, ta.selectionEnd, 'end'); ta.oninput(); }
    if (e.key === 'Enter') { const s = ta.selectionStart, before = ta.value.slice(0, s), indent = (before.split('\n').pop().match(/^\s*/) || [''])[0] + (/[{(\[]\s*$/.test(before) ? '  ' : ''); e.preventDefault(); ta.setRangeText('\n' + indent, s, ta.selectionEnd, 'end'); ta.oninput(); }
  };
  lines(); check();
  host.querySelector('#cCopy').onclick = async e => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(ta.value); } catch { ta.select(); document.execCommand('copy'); }
    const b = host.querySelector('#cCopy'); b.textContent = '✓ Copied'; setTimeout(() => { b.textContent = '📋 Copy'; }, 1500);
  };
  const help = scriptHelpPanel({ get: () => ta.value, getCode: () => ta.value, setCode: v => { ta.value = v; ta.oninput(); }, getErrors: () => [lastErr, ...[...out.querySelectorAll('.err')].map(x => x.textContent)].filter(Boolean).join('\n') });
  host.querySelector('#cHelp').append(help);
  host.querySelectorAll('.rtabs button[data-t]').forEach(b => b.onclick = () => {
    host.querySelectorAll('.rtabs button[data-t]').forEach(x => x.classList.toggle('on', x === b));
    host.querySelector('#cCode').classList.toggle('hide', b.dataset.t !== 'code');
    host.querySelector('#cHelp').classList.toggle('hide', b.dataset.t !== 'help');
    host.querySelector('#cApi').classList.toggle('hide', b.dataset.t !== 'api');
    // Script Help and the API reference take over the whole editor; the Script tab goes back to the side panel
    host.closest('.st-main')?.classList.toggle('code-full', b.dataset.t !== 'code');
    dispatchEvent(new Event('resize'));
  });
  return {
    log(kind, text, line) { out.append(el('div', { class: kind === 'error' ? 'err' : kind, text: (line ? `line ${line}: ` : '') + text })); out.scrollTop = out.scrollHeight; },
    refresh() { ta.value = get(); lines(); check(); },
  };
}
