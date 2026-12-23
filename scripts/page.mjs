// setup 在本机打开的网页。只由 127.0.0.1 提供，账号密码经本机进程直接发往站点。
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

export function page({ nonce, site, base, code, amount, signedIn, groups, group, verify, open }) {
  const options = groups.map(g =>
    `<option value="${esc(g.id)}"${g.id === group ? ' selected' : ''}>${esc(g.name)}（${g.count} 个模型）</option>`).join('');
  const price = `¥${amount}`;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(site)} · 配置 WorkBuddy</title>
<style nonce="${nonce}">
:root{color-scheme:light dark;--bg:#f3f4f1;--card:#fff;--text:#1d211c;--muted:#626a60;--line:#d5d9d1;--main:#1f6b4a;--on:#fff;--bad:#b3261e}
@media(prefers-color-scheme:dark){:root{--bg:#141714;--card:#1d211d;--text:#e8ebe5;--muted:#a0a89d;--line:#3a413a;--main:#7fd0a5;--on:#10251a;--bad:#ffb4ab}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--text);font:16px/1.6 system-ui,"Microsoft YaHei",sans-serif}
main{width:100%;max-width:440px;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:28px}
h1{font-size:22px;line-height:1.35;margin:0 0 6px}p{margin:0 0 18px;color:var(--muted);overflow-wrap:anywhere}
label{display:block;margin:0 0 14px;font-size:14px}
input,select{display:block;width:100%;margin-top:5px;padding:10px 12px;font:inherit;font-size:16px;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:8px}
button{font:inherit;padding:10px 16px;border-radius:8px;border:1px solid var(--line);background:none;color:var(--text);cursor:pointer}
button.main{width:100%;background:var(--main);border-color:var(--main);color:var(--on);font-weight:600}
button:disabled{opacity:.55;cursor:default}
:focus-visible{outline:2px solid var(--main);outline-offset:2px}
.tabs{display:flex;gap:8px;margin-bottom:18px}.tabs button{flex:1}.tabs [aria-pressed=true]{border-color:var(--main);color:var(--main);font-weight:600}
.row{display:flex;gap:8px;align-items:flex-end;margin-bottom:14px}.row label{flex:1;margin:0;min-width:0}.row button{white-space:nowrap}
#error{color:var(--bad);margin:14px 0 0}#error:empty{display:none}
#offer{border:1px solid var(--line);border-radius:8px;padding:12px 14px;margin-bottom:14px}#offer p{margin:4px 0 0;font-size:14px}
#starter{display:flex;justify-content:space-between;align-items:center;border:1px solid var(--main);border-radius:8px;padding:14px 16px;margin-bottom:14px}#starter strong{font-size:26px;line-height:1.2}
#qr{text-align:center;margin-top:16px}#qr-image{width:220px;max-width:100%;margin:0 auto 10px;background:#fff;border-radius:8px;overflow:hidden}#qr-image svg{display:block;width:100%;height:auto}#qr p{margin:4px 0;font-size:14px}
a,.link{color:var(--main);text-underline-offset:3px}.link{padding:0;border:0;text-decoration:underline}
.other{margin:20px 0 14px;font-size:14px}details{border-top:1px solid var(--line);padding-top:14px}summary{cursor:pointer;font-size:14px}details form{margin-top:12px}
</style></head><body><main>
<section id="auth">
<h1>把${esc(site)}接入 WorkBuddy</h1>
<p>登录后会自动创建 Key 并写好配置。密码只发送到 ${esc(new URL(base).host)}，不会保存在电脑上。</p>
<div class="tabs"${open ? '' : ' hidden'}><button type="button" data-mode="register">新用户注册</button><button type="button" data-mode="login">已有账号</button></div>
<form id="auth-form">
<label><span id="name-label">邮箱</span><input name="email" autocomplete="username" required maxlength="254"></label>
<div class="row" id="verify"><label>邮箱验证码<input name="verify_code" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label><button type="button" id="send">发送验证码</button></div>
<label>密码<input name="password" type="password" required maxlength="256"></label>
<button class="main" id="auth-submit"></button>
</form></section>
<section id="buy" hidden>
<h1>先充值，再开始使用</h1>
<p>充值金额进入你的账户余额，用多少扣多少。付款后自动进入下一步。</p>
<div id="starter"><span>首充包</span><strong>${esc(price)}</strong></div>
<button class="main" id="pay">支付宝付款 ${esc(price)}</button>
<div id="qr" hidden><div id="qr-image"></div><p id="qr-hint"></p><a id="qr-link" target="_blank" rel="noopener noreferrer"></a><p id="qr-state" role="status"></p></div>
<p class="other">想买套餐？<a href="${esc(base)}/#app/store" target="_blank" rel="noopener noreferrer" id="store">前往套餐商城</a>，用同一个账号登录购买，买完回到这里。<button type="button" class="link" id="recheck">我已购买，继续</button></p>
<details id="code-box"${code ? ' open' : ''}><summary>我有兑换码</summary>
<form id="code-form"><label>兑换码<input name="code" value="${esc(code)}" autocomplete="off" spellcheck="false" maxlength="100" required></label>
<div id="offer" hidden><strong></strong><div></div></div>
<button id="code-submit">查看兑换内容</button></form></details>
</section>
<section id="plan" hidden>
<h1>选择计费方式</h1>
<p id="wallet"></p>
<form id="plan-form">
<label>计费方式<select name="group">${options}</select></label>
<button class="main" id="plan-submit">完成配置</button>
</form></section>
<section id="done" hidden><h1>配置完成</h1><p id="summary"></p><p id="kept" hidden></p><p>请完全退出 WorkBuddy 再重新打开，然后在模型列表里选择。这个页面可以关闭了。</p></section>
<div id="error" role="alert"></div>
</main>
<script nonce="${nonce}">
const $ = id => document.getElementById(id);
const authForm = $('auth-form'), codeForm = $('code-form'), planForm = $('plan-form');
const verify = ${verify ? 'true' : 'false'};
let mode, previewed = '', timer = 0;

async function post(name, body) {
  let res;
  try {
    res = await fetch(name, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  } catch { throw Error('本机配置程序已退出，请重新运行 setup'); }
  const data = await res.json();
  if (!res.ok) throw Error(data.error);
  return data;
}
async function run(button, label, work) {
  const before = button.textContent;
  $('error').textContent = ''; button.disabled = true; button.textContent = label;
  try { await work(); } catch (e) { $('error').textContent = e.message; }
  finally { button.disabled = false; if (button.textContent === label) button.textContent = before; }
}
function setMode(next) {
  mode = next;
  const fresh = mode === 'register';
  document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode === mode));
  $('verify').hidden = !(fresh && verify);
  authForm.verify_code.required = fresh && verify;
  authForm.email.type = fresh ? 'email' : 'text';
  authForm.password.autocomplete = fresh ? 'new-password' : 'current-password';
  $('name-label').textContent = fresh ? '邮箱' : '邮箱或用户名';
  $('auth-submit').textContent = fresh ? '注册并继续' : '登录并继续';
  $('error').textContent = '';
}
function show(id) {
  for (const s of ['auth', 'buy', 'plan', 'done']) $(s).hidden = s !== id;
}
function advance(state) {
  if (!state.ready) {
    show('buy');
    $('pay').hidden = !state.canPay || !$('qr').hidden;
    if (!state.canPay) $('error').textContent = '支付宝充值暂未开放，请用兑换码或联系客服。';
    return false;
  }
  clearTimeout(timer);
  const select = planForm.group;
  if (state.plan && !select.querySelector('[value=plan]')) {
    select.prepend(new Option('使用套餐：' + state.plan, 'plan', true, true));
    select.value = 'plan';
  }
  $('wallet').textContent = (state.plan ? '已开通「' + state.plan + '」，' : '') + '账户余额 ¥' + state.balance + '。';
  show('plan');
  return true;
}
function watch() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const state = await post('paid', {});
      if (state.closed) {
        $('qr').hidden = true; $('pay').hidden = false;
        $('error').textContent = '这笔订单已关闭，没有扣款，请重新付款。';
        return;
      }
      if (state.ready && !$('buy').hidden) { $('error').textContent = ''; advance(state); return; }
      $('qr-state').textContent = '等待付款，付完会自动继续…';
    } catch (e) { $('qr-state').textContent = '核对付款失败：' + e.message; }
    if (!$('buy').hidden) watch();
  }, 4000);
}
function codeLabel() {
  const same = previewed && codeForm.code.value.trim() === previewed;
  if (!same) $('offer').hidden = true;
  $('code-submit').textContent = same ? '确认兑换' : '查看兑换内容';
}
document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => setMode(b.dataset.mode));
$('send').onclick = () => {
  if (!authForm.email.reportValidity()) return;
  run($('send'), '发送中…', async () => {
    await post('code', {email: authForm.email.value.trim()});
    $('send').textContent = '已发送，可重发';
  });
};
authForm.onsubmit = e => {
  e.preventDefault();
  run($('auth-submit'), '处理中…', async () => {
    const state = await post(mode, {email: authForm.email.value.trim(), password: authForm.password.value, verify_code: authForm.verify_code.value.trim()});
    authForm.password.value = '';
    advance(state);
  });
};
$('pay').onclick = () => run($('pay'), '正在生成付款码…', async () => {
  const order = await post('pay', {});
  $('qr-image').innerHTML = order.svg || '';
  $('qr-image').hidden = !order.svg;
  $('qr-hint').textContent = '请用支付宝' + (order.svg ? '扫码' : '') + '支付 ¥' + order.amount;
  $('qr-link').href = order.link;
  $('qr-link').textContent = order.svg ? '在手机上？点这里打开支付宝' : '打开支付宝收银台';
  $('qr-state').textContent = '等待付款，付完会自动继续…';
  $('qr').hidden = false; $('pay').hidden = true;
  watch();
});
$('recheck').onclick = () => run($('recheck'), '正在查询…', async () => {
  if (!advance(await post('account', {}))) throw Error('还没有查到套餐或余额。请确认商城登录的是同一个账号，并且已经付款成功。');
});
// 从商城回到这个页面时自动查一次
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || $('buy').hidden) return;
  try { const state = await post('account', {}); if (state.ready && !$('buy').hidden) advance(state); } catch {}
});
codeForm.code.oninput = codeLabel;
codeForm.onsubmit = e => {
  e.preventDefault();
  const code = codeForm.code.value.trim();
  run($('code-submit'), '处理中…', async () => {
    if (code !== previewed) {
      const offer = await post('preview', {code});
      previewed = code;
      $('offer').querySelector('strong').textContent = [offer.kind, offer.title].filter(Boolean).join(' · ') || '兑换码有效';
      $('offer').querySelector('div').replaceChildren(...offer.lines.map(t => Object.assign(document.createElement('p'), {textContent: t})));
      $('offer').hidden = false;
      return;
    }
    advance(await post('redeem', {code}));
  }).finally(codeLabel);
};
planForm.onsubmit = e => {
  e.preventDefault();
  run($('plan-submit'), '处理中…', async () => {
    const r = await post('finish', {group: planForm.group.value});
    $('summary').textContent = '已添加 ' + r.models.length + ' 个模型：' + r.models.join('、');
    if (r.keptExisting) {
      $('kept').textContent = '这些同名模型保留了你原来的配置：' + r.keptExisting.join('、');
      $('kept').hidden = false;
    }
    show('done');
  });
};
setMode(${open ? "'register'" : "'login'"});
${signedIn ? "post('account', {}).then(advance, e => { $('error').textContent = e.message; });" : ''}
</script></body></html>`;
}
