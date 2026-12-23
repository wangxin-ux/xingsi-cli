// setup 在本机打开的网页。只由 127.0.0.1 提供，账号密码经本机进程直接发往站点。
const esc = text => String(text ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

const CSS = `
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
main.wide{max-width:1180px;padding:32px 36px}
.brand{font-weight:700;margin:0 0 14px;color:var(--text)}.who{padding-bottom:18px;border-bottom:1px solid var(--line)}
#packs{display:grid;grid-template-columns:repeat(auto-fit,minmax(196px,1fr));gap:14px;border:0;margin:0 0 22px;padding:0}
.pack{position:relative;display:block;margin:0;padding:18px 16px;border:1px solid var(--line);border-radius:14px;cursor:pointer;background:var(--bg)}
.pack:has(:checked){border-color:var(--main);box-shadow:inset 0 0 0 1px var(--main);background:var(--card)}
.pack input{position:absolute;top:18px;right:16px;width:20px;height:20px;margin:0;padding:0;accent-color:var(--main)}
.pack b{display:inline-block;margin-right:26px;padding:2px 10px;border-radius:99px;background:var(--line);font-size:12.5px;line-height:1.6}
.pack:has(:checked) b{background:var(--main);color:var(--on)}
.pack .price{display:block;margin-top:10px;font-size:30px;font-weight:700;line-height:1.25}.pack .points{display:block;font-size:17px;font-weight:600}
.pack .credit{display:block;color:var(--muted);padding-bottom:12px;border-bottom:1px solid var(--line)}.pack .title{display:block;margin:12px 0 8px;font-weight:600}
.pack .line{display:block;color:var(--muted);padding-left:20px;position:relative}.pack .line::before{content:"✓";position:absolute;left:0;color:var(--main)}
.checkout{display:flex;gap:14px;align-items:center;border-top:1px solid var(--line);padding-top:20px}.checkout span{padding:10px 22px;border:1px solid var(--main);border-radius:8px;color:var(--main);font-weight:600;white-space:nowrap}
.note{margin:12px 0 0;font-size:13.5px}
@media(max-width:560px){body{padding:12px}main.wide{padding:22px 18px}.checkout{flex-direction:column;align-items:stretch;text-align:center}}
#qr{text-align:center;margin-top:16px}#qr-image{width:220px;max-width:100%;margin:0 auto 10px;background:#fff;border-radius:8px;overflow:hidden}#qr-image svg{display:block;width:100%;height:auto}#qr p{margin:4px 0;font-size:14px}
a,.link{color:var(--main);text-underline-offset:3px}.link{padding:0;border:0;text-decoration:underline}
.other{margin:20px 0 14px;font-size:14px}details{border-top:1px solid var(--line);padding-top:14px}summary{cursor:pointer;font-size:14px}details form{margin-top:12px}
.warn{margin:14px 0;padding:12px 14px;border:2px solid var(--bad);border-radius:8px;color:var(--bad);font-weight:700}
.account{border:1px solid var(--main);border-radius:8px;margin-bottom:16px}
.cred{display:flex;align-items:center;gap:12px;padding:12px 14px}.cred+.cred{border-top:1px solid var(--line)}
.cred span{color:var(--muted);font-size:14px;white-space:nowrap}.cred code{flex:1;min-width:0;font:600 16px/1.5 Consolas,Menlo,monospace;overflow-wrap:anywhere}
.cred button{padding:5px 12px;font-size:14px;white-space:nowrap}
.renew{margin:16px 0;padding:12px 14px;border:1px solid var(--line);border-radius:8px}.renew ol{margin:6px 0 0;padding-left:20px}.renew li{overflow-wrap:anywhere}
`;

const WARNING = '请立即截屏保存账号和密码！账号没有绑定邮箱，忘了密码无法自己找回。';
const credential = (label, value = '') => `<div class="cred"><span>${label}</span><code>${esc(value)}</code><button type="button" data-copy="${esc(value)}">复制</button></div>`;
const renewal = (base, wechat) => `<div class="renew"><strong>用完了怎么续费</strong>
<ol><li>打开 <a href="${esc(base)}/#app/wallet" target="_blank" rel="noopener noreferrer">${esc(new URL(base).host)}</a>，用这个账号登录，点顶部「钱包」→「金额充值」。</li>
<li>或者加客服微信 <b>${esc(wechat)}</b> 充值。</li></ol></div>`;
const COPY = `document.querySelectorAll('[data-copy]').forEach(b => b.onclick = async () => {
  try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = '已复制'; }
  catch { b.textContent = '请手动复制'; }
  setTimeout(() => { b.textContent = '复制'; }, 1500);
});`;

export function page({ nonce, site, base, code, signedIn, message, wechat, fixed, groups, group, verify, open }) {
  const options = groups.map(g =>
    `<option value="${esc(g.id)}"${g.id === group ? ' selected' : ''}>${esc(g.name)}（${g.count} 个模型）</option>`).join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(site)} · 配置 WorkBuddy</title>
<style nonce="${nonce}">${CSS}</style></head><body><main>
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
<div class="brand">${esc(site)}</div>
<h1>完成绑定并开通使用</h1>
<p class="who"><span id="new-account" hidden>${esc(message)}<br></span>账号 <strong id="who"></strong><span id="get-account" hidden> · <a href="download" download>下载账号密码</a></span> · <button type="button" class="link" id="leave">用自己的账号登录</button></p>
<fieldset id="packs" aria-label="选择充值档位"></fieldset>
<div class="checkout" id="checkout"><span>支付宝</span><button class="main" id="pay"></button></div>
<p class="note" id="pay-note">付款后进入你的网站钱包，按实际用量扣减，不自动续费。积分为展示单位，以到账余额为准。</p>
<div id="qr" hidden><div id="qr-image"></div><p id="qr-hint"></p><a id="qr-link" target="_blank" rel="noopener noreferrer"></a><p id="qr-state" role="status"></p></div>
<p class="other">想买套餐？<a href="${esc(base)}/#app/store" target="_blank" rel="noopener noreferrer" id="store">前往套餐商城</a>，用同一个账号登录购买，买完回到这里。<button type="button" class="link" id="recheck">我已购买，继续</button></p>
<details id="code-box"${code ? ' open' : ''}><summary>我有体验兑换码</summary>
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
<section id="done" hidden><h1>配置完成</h1><div id="saved" hidden><p>${esc(message)}</p><div class="warn" role="alert">⚠ ${WARNING}</div>
<div class="account">${credential('账号')}${credential('密码')}</div><p><a target="_blank" rel="noopener noreferrer">下载账号密码</a></p></div>
${renewal(base, wechat)}<p id="summary"></p><p id="kept" hidden></p><p>请完全退出 WorkBuddy 再重新打开，然后在模型列表里选择。这个页面可以关闭了。</p></section>
<div id="error" role="alert"></div>
</main>
<script nonce="${nonce}">
const $ = id => document.getElementById(id);
const authForm = $('auth-form'), codeForm = $('code-form'), planForm = $('plan-form');
const verify = ${verify ? 'true' : 'false'};
let mode, previewed = '', timer = 0;

${COPY}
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
  document.querySelector('main').classList.toggle('wide', id === 'buy');
}
function advance(state) {
  if (!state.ready) {
    show('buy');
    $('who').textContent = state.email;
    $('new-account').hidden = !(state.auto && state.fresh);
    $('get-account').hidden = !state.auto;
    $('leave').hidden = !state.auto;
    if ($('packs').dataset.for !== state.email) { $('packs').dataset.for = state.email; drawPacks(state.packs); }
    $('checkout').hidden = $('pay-note').hidden = !state.packs.length;
    if (!state.packs.length) $('error').textContent = '支付宝充值暂未开放，请用兑换码或联系客服。';
    return false;
  }
  clearTimeout(timer);
  const select = planForm.group;
  if (state.plan && !select.querySelector('[value=plan]')) {
    select.prepend(new Option('使用套餐：' + state.plan, 'plan', true, true));
    select.value = ${fixed ? 'true' : 'false'} || state.byPack ? '${esc(group)}' : 'plan'; // 刚充了余额就按余额扣
  }
  $('wallet').textContent = (state.plan ? '已开通「' + state.plan + '」，' : '') + '账户余额 ¥' + state.balance + '。';
  show('plan');
  if (state.auto) planForm.requestSubmit(); // 自动开的账号付完款直接配好，不用再点
  return true;
}
function el(tag, cls, text) {
  return Object.assign(document.createElement(tag), {className: cls, textContent: text});
}
function drawPacks(packs) {
  $('packs').replaceChildren(...packs.map((p, i) => {
    const card = el('label', 'pack', '');
    const radio = Object.assign(document.createElement('input'), {type: 'radio', name: 'pack', value: p.id, checked: i === 0});
    card.dataset.pay = p.pay;
    card.append(radio, el('b', '', p.tag + (p.bonus ? ' · 加赠 ' + p.bonus + '%' : '')), el('span', 'price', '¥' + p.pay),
      el('span', 'points', p.points.toLocaleString('en-US') + ' 积分'), el('span', 'credit', '到账余额 ¥' + p.credit),
      el('span', 'title', p.title), ...p.lines.map(t => el('span', 'line', t)));
    radio.onchange = () => { $('qr').hidden = true; $('error').textContent = ''; payLabel(); };
    return card;
  }));
  payLabel();
}
function payLabel() {
  const card = document.querySelector('.pack:has(:checked)');
  if (card) $('pay').textContent = '支付 ¥' + card.dataset.pay + ' 并激活本机';
  $('checkout').hidden = !card;
}
function watch() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const state = await post('paid', {});
      if (state.closed) {
        $('qr').hidden = true; $('checkout').hidden = false;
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
  const chosen = document.querySelector('.pack input:checked').value;
  const order = await post('pay', {pack: chosen});
  if (document.querySelector('.pack input:checked').value !== chosen) return; // 生成期间换了档位
  $('qr-image').innerHTML = order.svg || '';
  $('qr-image').hidden = !order.svg;
  $('qr-hint').textContent = '请用支付宝' + (order.svg ? '扫码' : '') + '支付 ¥' + order.amount;
  $('qr-link').href = order.link;
  $('qr-link').textContent = order.svg ? '在手机上？点这里打开支付宝' : '打开支付宝收银台';
  $('qr-state').textContent = '等待付款，付完会自动继续…';
  $('qr').hidden = false; $('checkout').hidden = true;
  watch();
});
$('leave').onclick = () => run($('leave'), '请稍候…', async () => {
  await post('leave', {});
  clearTimeout(timer);
  $('qr').hidden = true;
  setMode('login');
  show('auth');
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
    if (r.password) {
      $('saved').querySelectorAll('.cred').forEach((row, i) => {
        const value = [r.account, r.password][i];
        row.querySelector('code').textContent = row.querySelector('button').dataset.copy = value;
      });
      const link = $('saved').querySelector('a');
      if (r.accountUrl) link.href = r.accountUrl; else link.parentElement.hidden = true;
      $('saved').hidden = false;
    }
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

// 自动创建的账号：查看、复制、下载
export function accountPage({ nonce, base, accounts, message, wechat }) {
  const block = a => `<div class="account">${credential('账号', a.email)}${credential('密码', a.password)}</div>`;
  const [latest, ...older] = accounts;
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>您的星思云站账号</title>
<style nonce="${nonce}">${CSS}
a.main{display:block;text-align:center;padding:11px 16px;border-radius:8px;background:var(--main);color:var(--on);font-weight:600;text-decoration:none}
details{margin-top:18px}details .account{margin-top:12px;border-color:var(--line)}
</style></head><body><main>
<h1>${esc(message)}</h1>
<div class="warn" role="alert">⚠ ${WARNING}</div>
${block(latest)}
<a class="main" href="download" download>下载账号密码</a>
${renewal(base, wechat)}
${older.length ? `<details><summary>这台电脑上以前创建的账号（${older.length}）</summary>${older.map(block).join('')}</details>` : ''}
</main>
<script nonce="${nonce}">
${COPY}
</script></body></html>`;
}
