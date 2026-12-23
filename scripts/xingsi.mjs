#!/usr/bin/env node
// 星思云站 CLI：注册 / 登录 → 兑换 → 建 Key → 写入 WorkBuddy。零依赖，Node.js 18+。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { accountPage, page } from './page.mjs';

const qrcode = createRequire(import.meta.url)('./qrcode.cjs');

const VERSION = '1.5.0';
const SELF = fileURLToPath(import.meta.url);
const BASE = siteBase(process.env.XINGSI_BASE || 'https://xs.xinxinyuntu.top');
const HOME = process.env.XINGSI_HOME || path.join(os.homedir(), '.xingsi');
const CONFIG = path.join(HOME, 'config.json');
const STATE = path.join(HOME, 'setup-state.json');
const WECHAT = 'junc041011'; // 客服微信
const RENEWAL = `续费：打开 ${BASE}/#app/wallet ，用这个账号登录，点顶部「钱包」→「金额充值」；也可以加客服微信 ${WECHAT} 充值。`;
const PENDING = path.join(HOME, 'pending-account.json');
const ACCOUNT_STATE = path.join(HOME, 'account-page.json');
const PAGE_MINUTES = 30;
// 开通页的充值档。积分只是展示，付款后进的是网站钱包余额，到账多少按站点的充值规则算。
const PACKS = [
  { id: 'trial', yuan: '0.10', points: 1000, tag: '新人体验 · 限购一次', title: '先花一毛钱试试看', lines: ['每台电脑（同一网络）限购一次', '全部可用模型都能试'] },
  { id: 'p9', yuan: '9.90', points: 1300, tag: '入门', title: '体验全系模型', lines: ['全部可用模型随心切换', '按实际用量扣减'] },
  { id: 'p58', yuan: '58.80', points: 6000, tag: '日常按量', title: '日常办公、文档整理与多轮检索', lines: ['全部可用模型随心切换', '按实际用量扣减'] },
  { id: 'p199', yuan: '199.00', points: 22000, tag: '推荐', title: '适合高频办公、科研与独立开发', lines: ['适合长文档与深度思考', '按实际用量扣减'] },
  { id: 'p688', yuan: '688.00', points: 83000, tag: '重度使用', title: '适合重度工程与长期主力使用', lines: ['全部可用模型随心切换', '按实际用量扣减'] },
];
const QR_REUSE_MS = 20 * 60000; // 站点订单默认 30 分钟超时，二维码 20 分钟内重复使用

class Fail extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

function siteBase(value) {
  const url = new URL(value);
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (url.protocol !== 'https:' && !local) throw new Error('XINGSI_BASE 必须是 https 地址');
  return url.origin;
}

// ---------- 本地文件 ----------

function readJson(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
  raw = raw.replace(/^\uFEFF/, '');
  if (!raw.trim()) return null;
  try { return JSON.parse(raw); } catch { throw new Fail(`${file} 不是有效的 JSON，为避免损坏配置已停止，请先修复该文件`); }
}

function writePrivate(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2), { mode: 0o600 });
  fs.renameSync(temp, file);
}

// ---------- 站点接口 ----------

async function call(route, { method = 'GET', body, key, cookie } = {}) {
  const headers = { 'User-Agent': `xingsi-cli/${VERSION}`, Accept: 'application/json', 'X-Client': 'xingsi-cli' };
  if (body) headers['Content-Type'] = 'application/json';
  if (key) headers.Authorization = `Bearer ${key}`;
  if (cookie) headers.Cookie = cookie;
  let res;
  try {
    res = await fetch(BASE + route, { method, headers, body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(60000) });
  } catch {
    throw new Fail('连接星思云站失败，请检查网络后重试');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    const detail = data?.message || data?.error?.message || data?.error;
    throw new Fail(typeof detail === 'string' ? detail : `站点返回 HTTP ${res.status}`, res.status);
  }
  return { data, cookie: (res.headers.get('set-cookie') || '').match(/stellar_sid=[^;]+/)?.[0] || '' };
}

const action = (cookie, name, fields = {}) =>
  call('/api/action', { method: 'POST', cookie, body: { action: name, ...fields } }).then(r => r.data);
const plaza = () => call('/api/public/plaza').then(r => r.data.models || []);

const speaksChat = model => (model.endpoints || []).some(e => e.protocol === 'chat');

// 有 Chat 模型的计费分组。默认用「按倍率计费」（按 Token 扣费），所以排在最前，其次看可用模型数。
function billingGroups(models) {
  const groups = new Map();
  for (const model of models.filter(speaksChat)) {
    for (const g of model.group_prices || []) {
      if (!groups.has(g.id)) groups.set(g.id, { id: g.id, name: g.name, billing: g.billing, count: 0 });
      groups.get(g.id).count++;
    }
  }
  const token = g => Number(g.billing === 'token');
  return [...groups.values()].sort((a, b) => token(b) - token(a) || b.count - a.count);
}

// Key 实际能用的模型，去掉 WorkBuddy 用不了的（Claude 只接受 Messages 协议，生图模型没有对话接口）。
async function usableModels(key) {
  const [{ data }, catalog] = await Promise.all([call('/v1/models', { key }), plaza()]);
  const known = new Map(catalog.map(m => [m.id, m]));
  const usable = [], skipped = [];
  for (const { id } of data.data || []) {
    const info = known.get(id);
    const ok = info ? speaksChat(info) : !/^claude|image/i.test(id);
    if (ok) usable.push({ id, info });
    else skipped.push(id);
  }
  return { usable, skipped };
}

// ---------- WorkBuddy 配置 ----------

const workbuddyFile = () =>
  path.join(process.env.WORKBUDDY_CONFIG_DIR || path.join(os.homedir(), '.workbuddy'), 'models.json');

function loadWorkbuddy() {
  const file = workbuddyFile();
  const root = readJson(file);
  const list = root === null ? [] : Array.isArray(root) ? root : root.models ?? [];
  if (!Array.isArray(list) || (root !== null && typeof root !== 'object')) throw new Fail(`${file} 的结构无法识别，未做改动`);
  return { file, root, list };
}

// 只认本工具写入的条目：地址是本站，且 Key 是本工具建的。用户手动添加的同站模型不会被动到。
const isOurs = (entry, keys) =>
  typeof entry?.url === 'string' && entry.url.startsWith(BASE + '/') && keys.includes(entry.apiKey);

function entryFor({ id, info }, key) {
  const limits = info && info.max_output > 2048
    ? { maxInputTokens: info.max_input, maxOutputTokens: info.max_output } : {};
  return {
    id, name: id, vendor: '星思云站', url: `${BASE}/v1/chat/completions`, apiKey: key, ...limits,
    supportsToolCall: true, supportsImages: /^(gpt|gemini|kimi)/i.test(id), supportsReasoning: true, useCustomProtocol: false,
  };
}

function saveWorkbuddy({ file, root }, list, removedIds, addedIds) {
  let next = list;
  if (root && !Array.isArray(root)) {
    next = { ...root, models: list };
    if (Array.isArray(root.availableModels)) {
      next.availableModels = [...new Set([...root.availableModels.filter(id => !removedIds.includes(id)), ...addedIds])];
    }
  }
  const text = JSON.stringify(next, null, 2);
  let backup = null;
  if (fs.existsSync(file)) {
    if (fs.readFileSync(file, 'utf8') === text) return { changed: false, backup };
    backup = path.join(HOME, 'backups', `workbuddy-models-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.mkdirSync(path.dirname(backup), { recursive: true, mode: 0o700 });
    fs.copyFileSync(file, backup);
    fs.chmodSync(backup, 0o600);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o600 }); // 原地写入，WorkBuddy 监听的是这个文件本身
  return { changed: true, backup };
}

async function writeModels(config, { only, replace } = {}) {
  const { usable, skipped } = await usableModels(config.key);
  let chosen = usable;
  if (only?.length) {
    const missing = only.filter(id => !usable.some(m => m.id === id));
    if (missing.length) throw new Fail(`这把 Key 在 WorkBuddy 里用不了这些模型：${missing.join('、')}`);
    chosen = usable.filter(m => only.includes(m.id));
  }
  if (!chosen.length) throw new Fail('这把 Key 目前没有 WorkBuddy 可用的模型，请换一个分组或联系客服');

  const current = loadWorkbuddy();
  const keys = [config.key, ...(config.oldKeys || [])];
  const mine = current.list.filter(e => isOurs(e, keys)).map(e => e.id);
  let others = current.list.filter(e => !isOurs(e, keys));
  const taken = new Set(others.map(e => e?.id));
  const conflicts = chosen.filter(m => taken.has(m.id)).map(m => m.id);
  if (replace) others = others.filter(e => !conflicts.includes(e?.id));
  else chosen = chosen.filter(m => !conflicts.includes(m.id));

  const added = chosen.map(m => m.id);
  const saved = saveWorkbuddy(current, [...others, ...chosen.map(m => entryFor(m, config.key))], mine, added);
  return {
    file: current.file, models: added, backup: saved.backup, restartRequired: saved.changed,
    ...(conflicts.length && { [replace ? 'replaced' : 'keptExisting']: conflicts }),
    ...(skipped.length && { unsupported: skipped }),
  };
}

// ---------- 结果 ----------

async function balance(key) {
  let q;
  try { q = (await call('/api/key/quota', { key })).data; } catch (e) {
    if (e.status !== 400) throw e;
    // 没有套餐的账号，站点的 quota 接口会返回 400，改用 OpenAI 兼容的余额接口。
    const [total, used] = await Promise.all([
      call('/v1/dashboard/billing/subscription', { key }), call('/v1/dashboard/billing/usage', { key })]);
    q = { balance: (total.data.hard_limit_usd - used.data.total_usage / 100).toFixed(2) };
  }
  return {
    balance: q.balance,
    subscriptions: (q.subscriptions || []).map(s => ({
      plan: s.plan, ends: s.ends ? new Date(s.ends * 1000).toLocaleString('zh-CN') : null, pools: s.pools,
    })),
  };
}

function savedConfig() {
  const config = readJson(CONFIG);
  return config?.key && config.base === BASE ? config : null;
}

// 换新 Key：旧 Key 记下来，更新 WorkBuddy 时才认得出哪些条目是本工具写的。自动开的账号密码一直保留。
function saveKey(email, key, mode, billing) {
  const old = readJson(CONFIG);
  const same = old?.base === BASE ? old : null;
  const config = { base: BASE, email, key, mode, billing, accounts: (same?.accounts || []).map(({ unused, ...a }) => unused && a.email !== email ? { ...a, unused } : a),
    oldKeys: [...new Set([...(same?.oldKeys || []), ...(same?.key ? [same.key] : [])])] };
  writePrivate(CONFIG, config);
  return config;
}

function needConfig() {
  const config = savedConfig();
  if (!config) throw new Fail('还没有配置过，请先运行 setup');
  return config;
}

// ---------- 本机网页：账号密码只在这里输入，直接发往站点，不经过对话 ----------

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
  child.on('error', () => {});
  child.unref();
}

function qrSvg(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 5, margin: 10, scalable: true });
}

// 站点优先返回支付宝二维码；当面付不可用时返回已签名的网页收银台参数，拼成链接打开。
function paymentView(order) {
  if (/^https:\/\/qr\.alipay\.com\/[A-Za-z0-9_-]{6,200}$/.test(order.qr_code || '')) {
    return { amount: order.amount, link: order.qr_code, svg: qrSvg(order.qr_code) };
  }
  const url = new URL(order.gateway || 'about:blank');
  if (!/^openapi(-sandbox\.dl)?\.alipay(dev)?\.com$/.test(url.hostname) || url.protocol !== 'https:' || !order.fields?.sign) {
    throw new Fail('支付宝没有返回有效的付款信息，请稍后重试');
  }
  for (const [k, v] of Object.entries(order.fields)) url.searchParams.set(k, v);
  return { amount: order.amount, link: url.href };
}

// 按站点的充值规则算每一档的实付和到账；站点当前不收的金额不显示。
function packViews(payment, trial) {
  if (!payment?.enabled) return [];
  const cents = value => Math.round(Number(value) * 100);
  const views = [];
  for (const { yuan, ...pack } of PACKS) {
    const base = cents(yuan);
    if (pack.id === 'trial') {
      if (trial?.available) views.push({ ...pack, pay: Number(trial.amount), credit: Number(trial.credit).toFixed(2), bonus: 0 });
      continue;
    }
    const listed = (payment.presets || []).some(x => cents(x) === base);
    const custom = payment.custom_amount && base >= cents(payment.custom_min || 1) && base <= cents(payment.custom_max || 500);
    if (!(listed || custom) || base < cents(payment.min_amount || 0) || base > cents(payment.max_amount || Infinity)) continue;
    const tiers = (payment.bonus_tiers || []).filter(t => base >= cents(t.min)).sort((a, b) => a.min - b.min);
    const bonus = Number(tiers.at(-1)?.percent || 0);
    const credited = Math.floor(base * Number(payment.credit_rate || 1) + 1e-6);
    const fee = Math.ceil(base * Number(payment.fee_rate || 0) / 100 - 1e-6);
    views.push({ ...pack, pay: (base + fee) / 100, credit: ((credited + Math.floor(credited * bonus / 100 + 1e-6)) / 100).toFixed(2), bonus });
  }
  return views;
}

function pageReply(res, nonce) {
  return (status, body, type = 'application/json', extra = {}) => {
    res.writeHead(status, {
      'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      ...extra,
    });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };
}

async function setupPage(options, onReady) {
  const [catalog, site] = await Promise.all([plaza(), call('/api/session').then(r => r.data)]);
  const groups = billingGroups(catalog);
  const wanted = options.group && groups.find(g => String(g.id) === options.group || g.name === options.group);
  if (options.group && !wanted) throw new Fail(`没有这个分组，可选：${groups.map(g => `${g.name}（${g.id}）`).join('、')}`);

  const token = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(16).toString('base64');
  let cookie = '', email = '', subscription = null, made = null, paid = false, turn = Promise.resolve();
  const orders = []; // 本次打开的充值单，新的在前

  // 不用注册：先自动建好账号，客户打开网页就能选档付款。建不了时才显示注册和登录。
  let auto = null, fresh = false, byPack = false, before = null;
  const previous = previousAccount();
  if (!options.login) {
    const saved = autoAccount(options);
    fresh = !saved || Boolean(saved.unused);
    if (saved) {
      cookie = await loginAuto(saved).catch(e => { if (e.status === 401) return ''; throw e; });
      if (cookie) auto = saved.email;
    } else {
      const made = await openAccount('');
      if (made) { cookie = made.cookie; auto = made.email; }
    }
    if (auto) email = auto;
  }
  const isAuto = () => Boolean(auto) && email === auto && Boolean(cookie);

  const signedIn = () => { if (!cookie) throw new Fail('请先登录', 401); };
  const accept = result => {
    if (result.data.must_change_password) throw new Fail(`请先到 ${BASE} 登录并修改默认密码，再回来继续`);
    cookie = result.cookie;
    if (!cookie) throw new Fail('登录没有成功，请重试');
    return account();
  };
  // 能不能继续：有生效套餐、刚付过款，或钱包里本来就有余额（新用户赠送的体验金不算）。
  const account = async () => {
    const [store, view, trial] = await Promise.all([
      call('/api/store', { cookie }).then(r => r.data), call('/api/subscription', { cookie }).then(r => r.data),
      call('/api/payments/alipay/trial', { cookie }).then(r => r.data, () => null)]); // 站点没有体验包时不显示这一档
    const rules = trial?.rules || (await call('/api/workspace', { cookie })).data.payment;
    const active = (view.subscriptions || []).filter(s => s.status === 'active');
    const plan = active.find(s => String(s.id) === String(subscription)) || active[0];
    subscription = plan?.id ?? null;
    const wallet = Number(store.wallet) || 0;
    const gift = Number(site.registration?.signup_gift) || 0;
    before ??= { wallet, plans: active.length }; // 续费时要等到真的多出余额或套餐才算完成
    const funded = options.topup ? wallet > before.wallet || active.length > before.plans : Boolean(plan) || (wallet >= 1 && wallet > gift);
    return { email, auto: isAuto(), fresh, byPack, ready: paid || funded, balance: wallet.toFixed(2),
      plan: plan?.plan_name || null, packs: packViews(rules, trial) };
  };
  const routes = {
    account: () => { signedIn(); return account(); },
    // 改用自己的账号
    leave: async () => {
      if (cookie) await call('/api/logout', { method: 'POST', cookie, body: {} }).catch(() => {});
      cookie = ''; subscription = null; paid = byPack = false; before = null; orders.length = 0;
      return { ok: true };
    },
    pay: async p => {
      signedIn();
      const pack = PACKS.find(x => x.id === p.pack);
      if (!pack) throw new Fail('请选择充值档位');
      let order = orders.find(o => o.pack === pack.id && Date.now() - o.at < QR_REUSE_MS);
      if (!order) {
        const { data } = pack.id === 'trial'
          ? await call('/api/payments/alipay/trial', { method: 'POST', cookie, body: {} })
          : await call('/api/payments/alipay/checkout', { method: 'POST', cookie, body: { amount: pack.yuan, nonce: crypto.randomUUID() } });
        order = { pack: pack.id, id: data.order_id, at: Date.now(), view: paymentView(data) };
        orders.unshift(order);
      }
      return order.view;
    },
    // 换过二维码时客户可能付的是旧的那张，所以每一单都查。
    paid: async () => {
      signedIn();
      const states = await Promise.all(orders.map(o =>
        call('/api/payments/alipay/query', { method: 'POST', cookie, body: { order_id: o.id } }).then(r => r.data.status)));
      if (states.includes('paid')) { paid = byPack = true; return account(); }
      if (states.length && states.every(x => x === 'closed')) { orders.length = 0; return { ready: false, closed: true }; }
      return { ready: false };
    },
    code: p => call('/api/register/code', { method: 'POST', body: { email: p.email } }).then(() => ({ ok: true })),
    register: async p => {
      email = p.email;
      return accept(await call('/api/register', { method: 'POST',
        body: { role: 'user', email: p.email, username: p.email.length <= 64 ? p.email : p.email.split('@')[0], password: p.password, verify_code: p.verify_code || '' } }));
    },
    login: async p => {
      email = p.email;
      return accept(await call('/api/login', { method: 'POST', body: { name: p.email, password: p.password } }));
    },
    preview: async p => {
      signedIn();
      const r = await action(cookie, 'code.preview', { code: p.code });
      if (r.kind === 'reset') throw new Fail('这是重置卡，请到网站的兑换入口使用');
      return { kind: r.kind_name, title: r.title || r.plan_name || '', lines: (r.lines || []).filter(x => typeof x === 'string') };
    },
    redeem: async p => {
      signedIn();
      const r = await action(cookie, 'code.redeem', { code: p.code });
      subscription = r.subscription_id || r.result?.subscription_id || r.delivered?.subscription_id || null;
      paid = true;
      return account();
    },
    finish: async p => {
      signedIn();
      if (!made) {
        if (!(await account()).ready) throw new Fail('请先充值、购买套餐或使用兑换码');
        const usePlan = Boolean(subscription) && p.group === 'plan';
        const group = groups.find(g => g.id === Number(p.group)) || wanted || groups[0];
        if (!usePlan && !group) throw new Fail('站点目前没有可用的计费分组，请联系客服');
        const now = sameSite();
        if (now?.key && now.email === email && !options.group && !usePlan && now.mode === 'wallet') made = now; // 续费：原来的 Key 接着用
        const fields = usePlan ? { billing: 'package', subscription_id: String(subscription) }
          : { billing: 'wallet', group_id: group.id };
        // 先存下来：后面写配置失败时可用 sync 重试，不会重复建 Key
        made ||= saveKey(email, (await action(cookie, 'key.create', { label: 'WorkBuddy CLI', ...fields })).secret, usePlan ? 'package' : 'wallet', usePlan ? '套餐' : group.name);
      }
      const written = await writeModels(made, options);
      const left = await balance(made.key).catch(() => ({}));
      await call('/api/logout', { method: 'POST', cookie, body: {} }).catch(() => {});
      const page = isAuto() && fresh ? await showAccount({ noOpen: true }).catch(() => null) : null; // 这个网页马上关闭，另开一个给客户下载
      return { status: 'done', account: email, billing: made.billing, ...left,
        ...(isAuto() && (fresh ? { created: true, message: NEW_ACCOUNT, warning: SCREENSHOT, accountUrl: page?.url || null, ...previous } : { topUp: true })), renewal: RENEWAL, ...written };
    },
  };

  return new Promise((resolve, reject) => {
    let timer;
    const expire = () => {
      server.close();
      server.closeAllConnections();
      reject(new Fail(made ? 'Key 已建好但没有写完配置，请运行 sync' : '等待超时，请重新运行 setup。已付款的金额在账户余额里，重新登录即可继续'));
    };
    const extend = () => { clearTimeout(timer); timer = setTimeout(expire, PAGE_MINUTES * 60000); };
    const server = http.createServer(async (req, res) => {
      const reply = pageReply(res, nonce);
      const own = `127.0.0.1:${server.address().port}`;
      const [, given, name] = req.url.split('/');
      if (req.headers.host !== own || given !== token) return reply(404, { error: '页面不存在' });
      if (req.method === 'GET' && !name) {
        return reply(200, page({ nonce, site: site.site?.site_name || '星思云站', base: BASE, code: options.code || '',
          signedIn: Boolean(cookie), message: NEW_ACCOUNT, wechat: WECHAT, fixed: Boolean(wanted), groups, group: (wanted || groups[0])?.id, verify: site.registration?.email_verify !== false,
          open: site.registration?.open !== false }), 'text/html');
      }
      if (req.method === 'GET' && name === 'download' && isAuto()) {
        return reply(200, accountText(sameSite().accounts.filter(a => a.email === auto)), 'text/plain', DOWNLOAD);
      }
      if (req.method !== 'POST' || !Object.hasOwn(routes, name) || req.headers.origin !== `http://${own}`
        || !(req.headers['content-type'] || '').startsWith('application/json')) return reply(404, { error: '页面不存在' });
      // 排队执行：自动核对付款时客户也可能在点按钮。
      const previous = turn;
      let release;
      turn = new Promise(done => { release = done; });
      await previous;
      try {
        let raw = '';
        for await (const chunk of req) {
          raw += chunk;
          if (raw.length > 20000) throw new Fail('提交内容过长');
        }
        if (name !== 'paid') extend(); // 自动核对不算操作，免得没人用的网页一直开着
        const result = await routes[name](JSON.parse(raw || '{}'));
        // 密码只给网页显示，不进结果，免得出现在对话里
        const shown = name === 'finish' && result.created && sameSite().accounts.find(a => a.email === result.account);
        reply(200, shown ? { ...result, password: shown.password } : result);
        if (name === 'finish') {
          clearTimeout(timer);
          server.close(() => resolve(result));
          server.closeIdleConnections();
          setTimeout(() => server.closeAllConnections(), 1000).unref();
        }
      } catch (e) {
        reply(400, { error: e instanceof Fail ? e.message : '本机处理失败：' + e.message });
      } finally { release(); }
    });
    extend();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${server.address().port}/${token}/`;
      onReady(url);
      if (!options.noOpen) openBrowser(url);
    });
  });
}

// ---------- 有兑换码：自动开号，不用注册 ----------

const NEW_ACCOUNT = '已为您自动创建账号，请记住您的账号密码。';
const SCREENSHOT = '⚠ 重要：账号和密码显示在刚打开的网页上，请立即截屏保存！账号没有绑定邮箱，忘了密码无法自己找回。';

function strongPassword() {
  const sets = ['abcdefghijkmnpqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!@#%*-_=+']; // 去掉了 0O1lI 这类易混字符
  const pick = set => set[crypto.randomInt(set.length)];
  const chars = [...sets.map(pick), ...Array.from({ length: 16 }, () => pick(sets.join('')))];
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

const sameSite = () => { const c = readJson(CONFIG); return c?.base === BASE ? c : null; };

// 这次该用哪个自动开的账号：正在用的那个，或之前建好还没用上的空账号（unused）。
function autoAccount(options) {
  const config = sameSite();
  const own = !options.new && config?.accounts?.find(a => a.email === config.email);
  return own || config?.accounts?.find(a => a.unused) || null;
}

// 换到自动开的账号之前，这台电脑用的是客户自己注册的账号：告诉客户，那边的余额还在。
function previousAccount() {
  const config = sameSite();
  return config?.key && !config.accounts?.some(a => a.email === config.email) ? { previousAccount: config.email } : {};
}

// 把自动开的账号设为当前账号。
function adopt(email) {
  const { key, mode, billing, ...config } = sameSite();
  writePrivate(CONFIG, { ...config, email, accounts: config.accounts.map(({ unused, ...a }) => a.email === email ? a : { ...a, ...(unused && { unused }) }),
    oldKeys: [...new Set([...(config.oldKeys || []), ...(key ? [key] : [])])] });
}

// 自动开号：有码就用码开号并兑换，没有码就开一个空账号，付款后再用。
// 密码先存盘再提交：万一响应丢了，重新运行会用同一个密码取回账号。
// 返回 null 表示不能自动开号（旧版码、重置卡、站点限制，或站点还没有这个接口），改走网页登录。
async function openAccount(code) {
  const id = code ? code.replace(/[\s_-]/g, '').toUpperCase() : 'new';
  let pending = readJson(PENDING);
  if (pending?.base !== BASE || pending.code !== id) {
    pending = { base: BASE, code: id, nonce: crypto.randomUUID(), password: strongPassword() };
    writePrivate(PENDING, pending);
  }
  const { password, nonce } = pending;
  let result;
  try {
    result = await call(code ? '/api/register/redeem' : '/api/register/auto', { method: 'POST', body: code ? { code, password } : { nonce, password } });
  } catch (e) {
    if (e.status) fs.rmSync(PENDING, { force: true });
    if ((code ? [401, 404, 422] : [401, 403, 404, 429]).includes(e.status)) return null;
    throw e;
  }
  const email = result.data.user.name;
  const old = sameSite() || { base: BASE, oldKeys: [] };
  writePrivate(CONFIG, { ...old, accounts: [...(old.accounts || []), { email, password, created: Date.now(), unused: true }] });
  if (code) adopt(email); // 码已经用掉，这就是当前账号；空账号等付完款再换上
  fs.rmSync(PENDING, { force: true });
  return { cookie: result.cookie, email };
}

const loginAuto = saved => call('/api/login', { method: 'POST', body: { name: saved.email, password: saved.password } }).then(r => r.cookie);

// 不需要客户操作的配置：自动开号，或给之前自动开的账号续杯。不适用时返回 null。
async function autoSetup(options) {
  const saved = autoAccount(options), previous = previousAccount();
  if (!options.code && (!saved || saved.unused)) return null; // 还没付款：去开通页
  if (options.group && !billingGroups(await plaza()).some(g => String(g.id) === options.group || g.name === options.group)) {
    throw new Fail('没有这个分组，请运行 groups 查看');
  }

  let cookie, kind = null;
  if (saved) {
    try {
      cookie = await loginAuto(saved);
    } catch (e) {
      if (e.status === 401) return null; // 客户在网站上改过密码
      throw e;
    }
    if (options.code) kind = (await action(cookie, 'code.redeem', { code: options.code })).kind;
    if (saved.unused) adopt(saved.email);
  } else {
    cookie = (await openAccount(options.code))?.cookie;
    if (!cookie) return null;
  }

  let current = readJson(CONFIG);
  const { data } = await call('/api/subscription', { cookie });
  const hasPlan = (data.subscriptions || []).some(s => s.status === 'active');
  const mode = options.group || kind === 'balance' ? 'wallet' : hasPlan ? 'package' : 'wallet';
  // 续杯时扣费方式没变就继续用原来的 Key。套餐 Key 不绑定某一份套餐，新买的自动接着用。
  // 没有码还走到这里，说明原来的 Key 没建好或已失效。
  if (!current.key || current.mode !== mode || options.group || !options.code) {
    const groups = billingGroups(await plaza());
    const group = options.group ? groups.find(g => String(g.id) === options.group || g.name === options.group) : groups[0];
    if (mode === 'wallet' && !group) throw new Fail('站点目前没有可用的计费分组，请联系客服');
    const { secret } = await action(cookie, 'key.create', { label: 'WorkBuddy CLI',
      ...(mode === 'package' ? { billing: 'package' } : { billing: 'wallet', group_id: group.id }) });
    current = saveKey(current.email, secret, mode, mode === 'package' ? '套餐' : group.name);
  }
  await call('/api/logout', { method: 'POST', cookie, body: {} }).catch(() => {});

  const fresh = !saved || saved.unused;
  const page = !fresh ? null : await showAccount(options).catch(() => null); // 配置写失败也要先让客户拿到账号
  const written = await writeModels(current, options);
  return { status: 'done', account: current.email, billing: current.billing, ...await balance(current.key).catch(() => ({})),
    ...(!fresh ? { topUp: Boolean(options.code) } : { created: true, message: NEW_ACCOUNT, warning: SCREENSHOT, accountUrl: page?.url || null, ...previous }), renewal: RENEWAL, ...written };
}

// 账号密码页：后台开一个本机网页，客户在上面查看、复制和下载。密码不输出到对话里。
async function showAccount(options) {
  if (!readJson(CONFIG)?.accounts?.length) throw new Fail('这台电脑上没有自动创建的账号');
  const state = await startWorker(['account', ...(options.noOpen ? ['--no-open'] : [])], ACCOUNT_STATE);
  return { url: state.url, message: '请在打开的网页里查看并下载账号密码' };
}

const accountText = accounts => '\uFEFF' + ['星思云站账号', `登录网址：${BASE}`, '',
  ...accounts.flatMap(a => [`账号：${a.email}`, `密码：${a.password}`, '']), RENEWAL, '', '请妥善保管，不要发给别人。'].join('\r\n');
const DOWNLOAD = { 'Content-Disposition': `attachment; filename="xingsi-account.txt"; filename*=UTF-8''${encodeURIComponent('星思云站账号.txt')}` };

function serveAccount(options) {
  const config = readJson(CONFIG);
  const accounts = config.accounts.slice().reverse().sort((a, b) => (b.email === config.email) - (a.email === config.email)); // 正在用的排最前
  const token = crypto.randomBytes(24).toString('base64url'), nonce = crypto.randomBytes(16).toString('base64');
  const server = http.createServer((req, res) => {
    const reply = pageReply(res, nonce);
    const [, given, name] = req.url.split('/');
    if (req.method !== 'GET' || req.headers.host !== `127.0.0.1:${server.address().port}` || given !== token) return reply(404, { error: '页面不存在' });
    if (!name) return reply(200, accountPage({ nonce, base: BASE, accounts, message: NEW_ACCOUNT, wechat: WECHAT }), 'text/html');
    if (name === 'download') {
      return reply(200, accountText(accounts), 'text/plain', DOWNLOAD);
    }
    return reply(404, { error: '页面不存在' });
  });
  server.listen(0, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}/${token}/`;
    writePrivate(ACCOUNT_STATE, { id: options.worker, status: 'waiting', url });
    if (!options.noOpen) openBrowser(url);
  });
  setTimeout(() => process.exit(0), PAGE_MINUTES * 60000);
}

// ---------- 命令 ----------

// 在后台启动自己，等它把状态写进文件。
async function startWorker(args, file) {
  const id = crypto.randomUUID();
  spawn(process.execPath, [SELF, ...args, '--worker', id], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  for (let i = 0; i < 100; i++) {
    await sleep(200);
    const state = readJson(file);
    if (state?.id !== id) continue;
    if (state.status === 'error') throw new Fail(state.error);
    return state;
  }
  throw new Fail('本机网页没有启动成功，请重试');
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function setup(options, argv) {
  if (/^[\sx_-]*$/i.test(options.code || '')) delete options.code; // 照抄示例里的 XXXX，等于没有码
  const config = savedConfig();
  if (config && !options.new && !options.code && !options.group && !options.worker && !options.login && !options.topup) {
    try {
      const left = await balance(config.key);
      if (Number(left.balance) > 0 || left.subscriptions.length) { // 用完了就往下走，打开网页续费
        return { status: 'done', reused: true, account: config.email, billing: config.billing, ...left, renewal: RENEWAL, ...await writeModels(config, options) };
      }
      options.topup = Boolean(config.accounts?.some(a => a.email === config.email));
    } catch (e) {
      if (![401, 403].includes(e.status)) throw e; // 只有 Key 确实失效才重新登录
    }
  }
  loadWorkbuddy(); // 配置文件有问题就先停下，不要等客户注册完才发现

  // 自己注册的账号换计费分组：只能登录那个账号来换
  if (options.group && !options.code && !options.new && config && !config.accounts?.some(a => a.email === config.email)) options.login = true;

  if (!options.worker && !options.login && !options.topup) {
    const result = await autoSetup(options);
    if (result) return result;
  }

  if (options.worker) {
    const save = data => writePrivate(STATE, { id: options.worker, pid: process.pid, ...data });
    try { save(await setupPage(options, url => save({ status: 'waiting', url }))); }
    catch (e) { save({ status: 'error', error: e.message }); }
    return null;
  }
  if (options.background) {
    const args = argv.filter(a => a !== '--background' && a !== '--topup');
    const state = await startWorker([...args, ...(options.topup ? ['--topup'] : [])], STATE);
    return { status: state.status, url: state.url, next: '请客户在打开的网页里选一档付款，然后运行 wait' };
  }
  return setupPage(options, url => console.error(`请在浏览器里选一档付款（${PAGE_MINUTES} 分钟内有效）：\n${url}\n`));
}

async function wait(options) {
  const seconds = Number(options.timeout || 90);
  if (!(seconds > 0)) throw new Fail('--timeout 需要是正数（秒）');
  const until = Date.now() + seconds * 1000;
  for (;;) {
    const state = readJson(STATE);
    if (!state) throw new Fail('没有进行中的配置，请先运行 setup');
    const { id, pid, ...result } = state;
    if (state.status === 'error') throw new Fail(state.error);
    if (state.status === 'done') return result;
    try { process.kill(pid, 0); } catch { throw new Fail('配置网页已关闭，请重新运行 setup'); }
    if (Date.now() >= until) return { status: 'waiting', url: state.url, next: '客户还没完成，请再次运行 wait' };
    await sleep(500);
  }
}

async function test(options) {
  const config = needConfig();
  const model = options.model || loadWorkbuddy().list.find(e => isOurs(e, [config.key]))?.id;
  if (!model) throw new Fail('没有可测试的模型，请用 --model 指定');
  const started = Date.now();
  const { data } = await call('/v1/chat/completions', { method: 'POST', key: config.key,
    body: { model, messages: [{ role: 'user', content: '只回复两个字：成功' }], max_tokens: 200 } });
  return { status: 'ok', model, seconds: (Date.now() - started) / 1000, reply: data.choices?.[0]?.message?.content ?? '' };
}

function restore() {
  const config = needConfig();
  const current = loadWorkbuddy();
  const keys = [config.key, ...(config.oldKeys || [])];
  const removed = current.list.filter(e => isOurs(e, keys)).map(e => e.id);
  if (!removed.length) return { status: 'done', removed, file: current.file };
  const saved = saveWorkbuddy(current, current.list.filter(e => !isOurs(e, keys)), removed, []);
  return { status: 'done', removed, file: current.file, backup: saved.backup, restartRequired: saved.changed };
}

const HELP = `星思云站 CLI ${VERSION}（${BASE}）

  setup               配置 WorkBuddy：自动创建账号，在网页里选一档付款
    --code <兑换码>     自动创建账号、兑换并配好，不用付款；再次使用会给同一个账号续杯
    --login            不自动创建账号，在网页里登录自己的账号
    --group <编号|名称>  指定计费分组，默认按倍率计费
    --models <a,b>     只添加这些模型
    --replace          同名模型改用星思云站（默认保留客户原来的）
    --new              不用之前的账号，重新开始
    --background       后台等待，配合 wait 使用（给 AI 助手用）
    --no-open          不自动打开浏览器
  wait [--timeout 90]  等待后台配置完成
  account             打开网页，查看和下载自动创建的账号密码
  status              查看余额和套餐
  sync                按站点最新模型更新 WorkBuddy（也支持 --models、--replace）
  groups              列出计费分组
  test [--model id]   发一条真实请求测试（会产生少量费用）
  recharge            打开网页选档续费，付完用 wait 等结果
  restore             移除本工具写入的模型，其他配置不动`;

async function main() {
  const argv = process.argv.slice(2);
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: {
    code: { type: 'string' }, group: { type: 'string' }, models: { type: 'string' }, model: { type: 'string' },
    timeout: { type: 'string' }, worker: { type: 'string' }, replace: { type: 'boolean' }, new: { type: 'boolean' }, login: { type: 'boolean' }, topup: { type: 'boolean' },
    background: { type: 'boolean' }, 'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  const options = { ...values, noOpen: values['no-open'], only: values.models?.split(',').map(s => s.trim()).filter(Boolean) };
  const command = values.help ? 'help' : positionals[0] || 'help';
  const commands = {
    help: () => { console.log(HELP); return null; },
    setup: () => setup(options, argv),
    wait: () => wait(options),
    account: () => options.worker ? serveAccount(options) : showAccount(options),
    status: async () => {
      const config = needConfig();
      return { account: config.email, billing: config.billing, ...await balance(config.key) };
    },
    sync: async () => ({ status: 'done', ...await writeModels(needConfig(), options) }),
    groups: async () => billingGroups(await plaza()),
    test: () => test(options),
    recharge: () => {
      const config = needConfig();
      if (config.accounts?.some(a => a.email === config.email)) { // 自动开的账号：不用登录，直接在开通页选档付款
        return setup({ ...options, topup: true, background: !options.worker }, argv);
      }
      const url = `${BASE}/#app/wallet`;
      if (!options.noOpen) openBrowser(url);
      return { url };
    },
    restore,
  };
  if (!Object.hasOwn(commands, command)) throw new Fail(`没有这个命令：${command}，运行 help 查看用法`);
  const result = await commands[command]();
  if (result) console.log(JSON.stringify(result, null, 2));
}

main().catch(e => {
  console.log(JSON.stringify({ status: 'error', error: e.message }, null, 2));
  process.exitCode = 1;
});
