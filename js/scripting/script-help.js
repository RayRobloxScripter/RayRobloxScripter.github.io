// Script Help: ask Dash Lite 1.2 to write, fix or explain your room script (50 questions a day).
import { el, esc, toast } from '../core/ui.js';
import { service, ME } from '../core/auth.js';
import { CONFIG } from '../core/config.js';

export function scriptHelpPanel({ getCode, setCode, getErrors }) {
  const root = el('div', { class: 'help-panel' });
  root.innerHTML = `
    <div class="help-head"><b>Script Help</b><span class="help-model">Dash Lite 1.2</span><span class="help-left dim" id="hLeft"></span></div>
    <div class="help-log" id="hLog"><div class="help-msg bot">Hi! Tell me what your room should do — like “make the door open when I touch the button” — and I’ll write the script. I can also fix errors or explain code.</div></div>
    <div class="help-quick">
      <button class="chip" data-q="Fix the errors in my script.">Fix errors</button>
      <button class="chip" data-q="Explain what my script does, step by step.">Explain</button>
      <button class="chip" data-q="Add a coin collecting system with a Coins stat.">Coins</button>
      <button class="chip" data-q="Make a moving platform that goes back and forth.">Moving platform</button>
    </div>
    <form class="help-form" id="hForm"><textarea id="hIn" rows="2" maxlength="1500" placeholder="Ask Script Help…"></textarea><button class="btn primary sm" id="hSend">Send</button></form>`;
  const log = root.querySelector('#hLog'), input = root.querySelector('#hIn'), left = root.querySelector('#hLeft'), btn = root.querySelector('#hSend');
  const history = [];
  const showLeft = n => { left.textContent = n == null ? '' : `${n} of ${CONFIG.scriptHelpPerDay} left today`; };
  if (ME?.help) service('/help/left', { help: ME.help }).then(j => showLeft(j.left)).catch(() => {});
  const add = (who, html) => { const m = el('div', { class: 'help-msg ' + who, html }); log.append(m); log.scrollTop = log.scrollHeight; return m; };
  function render(text) {
    // ```code``` blocks get an "Insert" button
    return esc(text).replace(/```(?:js|javascript)?\n?([\s\S]*?)```/g, (_, code) => `<div class="code-card"><pre>${code}</pre><div class="row"><button class="btn sm primary ins" data-mode="replace">Use this script</button><button class="btn sm ghost ins" data-mode="append">Add to end</button><button class="btn sm ghost cp">Copy</button></div></div>`).replace(/\n/g, '<br>');
  }
  async function ask(q) {
    if (!q.trim()) return;
    if (!ME?.help) return toast('Sign in to use Script Help.');
    add('me', esc(q)); input.value = ''; btn.disabled = true;
    const wait = add('bot', '<span class="typing"><i></i><i></i><i></i></span>');
    try {
      const errs = getErrors?.() || '';
      const j = await service('/help', { help: ME.help, prompt: q, code: getCode().slice(0, 12000), errors: errs.slice(0, 2000), history: history.slice(-6) });
      history.push({ role: 'user', content: q }, { role: 'assistant', content: j.reply });
      wait.innerHTML = render(j.reply);
      wait.querySelectorAll('.code-card').forEach(card => {
        const code = card.querySelector('pre').textContent;
        card.querySelectorAll('.ins').forEach(b => b.onclick = () => { setCode(b.dataset.mode === 'append' ? getCode().trimEnd() + '\n\n' + code : code); toast('Script updated'); });
        card.querySelector('.cp').onclick = () => navigator.clipboard.writeText(code).then(() => toast('Copied'));
      });
      showLeft(j.left);
    } catch (e) {
      wait.innerHTML = esc(e.status === 429 ? `You’ve used all ${CONFIG.scriptHelpPerDay} Script Help questions for today. They reset at midnight (UTC).` : 'Script Help couldn’t answer: ' + e.message);
      if (e.data?.left != null) showLeft(e.data.left);
    } finally { btn.disabled = false; log.scrollTop = log.scrollHeight; }
  }
  root.querySelector('#hForm').onsubmit = e => { e.preventDefault(); ask(input.value); };
  input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(input.value); } };
  root.querySelectorAll('.chip').forEach(c => c.onclick = () => ask(c.dataset.q));
  return root;
}
