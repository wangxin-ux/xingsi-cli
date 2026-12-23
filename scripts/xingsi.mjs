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
import { page } from './page.mjs';

const qrcode = createRequire(import.meta.url)('./qrcode.cjs');

const VERSION = '1.1.0';
const SELF = fileURLToPath(import.meta.url);
const BASE = siteBase(process.env.XINGSI_BASE || 'https://xs.xinxinyuntu.top');
const HOME = process.env.XINGSI_HOME || path.join(os.homedir(), '.xingsi');
const CONFIG = path.join(HOME, 'config.json');
const STATE = path.join(HOME, 'setup-state.json');
const PAGE_MINUTES = 30;
const STARTER_YUAN = '9.90'; // 首充包金额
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
  const headers = { 'User-Agent': `xingsi-cli/${VERSION}`, Accept: 'application/json' };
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

async function setupPage(options, onReady) {
  const [catalog, site] = await Promise.all([plaza(), call('/api/session').then(r => r.data)]);
  const groups = billingGroups(catalog);
  const wanted = options.group && groups.find(g => String(g.id) === options.group || g.name === options.group);
  if (options.group && !wanted) throw new Fail(`没有这个分组，可选：${groups.map(g => `${g.name}（${g.id}）`).join('、')}`);

  const token = crypto.randomBytes(24).toString('base64url');
  const nonce = crypto.randomBytes(16).toString('base64');
  let cookie = '', email = '', subscription = null, made = null, paid = false, turn = Promise.resolve();
  const orders = []; // 本次打开的充值单，新的在前

  const signedIn = () => { if (!cookie) throw new Fail('请先登录', 401); };
  const accept = result => {
    if (result.data.must_change_password) throw new Fail(`请先到 ${BASE} 登录并修改默认密码，再回来继续`);
    cookie = result.cookie;
    if (!cookie) throw new Fail('登录没有成功，请重试');
    return account();
  };
  // 能不能继续：有生效套餐、刚付过款，或钱包里本来就有余额（新用户赠送的体验金不算）。
  const account = async () => {
    const [store, view] = await Promise.all([
      call('/api/store', { cookie }).then(r => r.data), call('/api/subscription', { cookie }).then(r => r.data)]);
    const active = (view.subscriptions || []).filter(s => s.status === 'active');
    const plan = active.find(s => String(s.id) === String(subscription)) || active[0];
    subscription = plan?.id ?? null;
    const wallet = Number(store.wallet) || 0;
    const gift = Number(site.registration?.signup_gift) || 0;
    return { ready: paid || Boolean(plan) || (wallet >= 1 && wallet > gift), balance: wallet.toFixed(2),
      plan: plan?.plan_name || null, canPay: Boolean(store.payment?.enabled) };
  };
  const routes = {
    account: () => { signedIn(); return account(); },
    pay: async () => {
      signedIn();
      if (!orders[0] || Date.now() - orders[0].at > QR_REUSE_MS) {
        const { data } = await call('/api/payments/alipay/checkout', { method: 'POST', cookie,
          body: { amount: STARTER_YUAN, nonce: crypto.randomUUID() } });
        orders.unshift({ id: data.order_id, at: Date.now(), view: paymentView(data) });
      }
      return orders[0].view;
    },
    // 换过二维码时客户可能付的是旧的那张，所以每一单都查。
    paid: async () => {
      signedIn();
      const states = await Promise.all(orders.map(o =>
        call('/api/payments/alipay/query', { method: 'POST', cookie, body: { order_id: o.id } }).then(r => r.data.status)));
      if (states.includes('paid')) { paid = true; return account(); }
      if (states[0] === 'closed') { orders.length = 0; return { ready: false, closed: true }; }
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
        const fields = usePlan ? { billing: 'package', subscription_id: String(subscription) }
          : { billing: 'wallet', group_id: group.id };
        const { secret } = await action(cookie, 'key.create', { label: 'WorkBuddy CLI', ...fields });
        const old = readJson(CONFIG);
        made = { base: BASE, email, key: secret, billing: usePlan ? '套餐' : group.name,
          oldKeys: [...new Set([...(old?.oldKeys || []), ...(old?.key ? [old.key] : [])])] };
        writePrivate(CONFIG, made); // 先存下来：后面写配置失败时可用 sync 重试，不会重复建 Key
      }
      const written = await writeModels(made, options);
      const left = await balance(made.key).catch(() => ({}));
      await call('/api/logout', { method: 'POST', cookie, body: {} }).catch(() => {});
      return { status: 'done', account: email, billing: made.billing, ...left, ...written };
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
      const reply = (status, body, type = 'application/json') => {
        res.writeHead(status, {
          'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
          'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
          'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
        });
        res.end(type === 'application/json' ? JSON.stringify(body) : body);
      };
      const own = `127.0.0.1:${server.address().port}`;
      const [, given, name] = req.url.split('/');
      if (req.headers.host !== own || given !== token) return reply(404, { error: '页面不存在' });
      if (req.method === 'GET' && !name) {
        return reply(200, page({ nonce, site: site.site?.site_name || '星思云站', base: BASE, code: options.code || '',
          amount: Number(STARTER_YUAN), signedIn: Boolean(cookie), groups, group: (wanted || groups[0])?.id, verify: site.registration?.email_verify !== false,
          open: site.registration?.open !== false }), 'text/html');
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
        reply(200, result);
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

// ---------- 命令 ----------

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function setup(options, argv) {
  const config = savedConfig();
  if (config && !options.new && !options.code && !options.group && !options.worker) {
    try {
      const written = await writeModels(config, options);
      return { status: 'done', reused: true, account: config.email, billing: config.billing,
        ...await balance(config.key).catch(() => ({})), ...written };
    } catch (e) {
      if (![401, 403].includes(e.status)) throw e; // 只有 Key 确实失效才重新登录
    }
  }
  loadWorkbuddy(); // 配置文件有问题就先停下，不要等客户注册完才发现

  if (options.worker) {
    const save = data => writePrivate(STATE, { id: options.worker, pid: process.pid, ...data });
    try { save(await setupPage(options, url => save({ status: 'waiting', url }))); }
    catch (e) { save({ status: 'error', error: e.message }); }
    return null;
  }
  if (options.background) {
    const id = crypto.randomUUID();
    const child = spawn(process.execPath, [SELF, ...argv.filter(a => a !== '--background'), '--worker', id],
      { detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
    for (let i = 0; i < 100; i++) {
      await sleep(200);
      const state = readJson(STATE);
      if (state?.id !== id) continue;
      if (state.status === 'error') throw new Fail(state.error);
      return { status: state.status, url: state.url, next: '请客户在打开的网页里完成注册或登录，然后运行 wait' };
    }
    throw new Fail('本机网页没有启动成功，请重试');
  }
  return setupPage(options, url => console.error(`请在浏览器里完成注册或登录（${PAGE_MINUTES} 分钟内有效）：\n${url}\n`));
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

  setup               注册或登录、充值或兑换、建 Key，并写入 WorkBuddy
    --code <兑换码>     购买后拿到的兑换码，网页里会自动填好
    --group <编号|名称>  指定计费分组，默认按倍率计费
    --models <a,b>     只添加这些模型
    --replace          同名模型改用星思云站（默认保留客户原来的）
    --new              重新登录并新建 Key
    --background       后台等待，配合 wait 使用（给 AI 助手用）
    --no-open          不自动打开浏览器
  wait [--timeout 90]  等待后台配置完成
  status              查看余额和套餐
  sync                按站点最新模型更新 WorkBuddy（也支持 --models、--replace）
  groups              列出计费分组
  test [--model id]   发一条真实请求测试（会产生少量费用）
  recharge            打开充值页面
  restore             移除本工具写入的模型，其他配置不动`;

async function main() {
  const argv = process.argv.slice(2);
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: {
    code: { type: 'string' }, group: { type: 'string' }, models: { type: 'string' }, model: { type: 'string' },
    timeout: { type: 'string' }, worker: { type: 'string' }, replace: { type: 'boolean' }, new: { type: 'boolean' },
    background: { type: 'boolean' }, 'no-open': { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  const options = { ...values, noOpen: values['no-open'], only: values.models?.split(',').map(s => s.trim()).filter(Boolean) };
  const command = values.help ? 'help' : positionals[0] || 'help';
  const commands = {
    help: () => { console.log(HELP); return null; },
    setup: () => setup(options, argv),
    wait: () => wait(options),
    status: async () => {
      const config = needConfig();
      return { account: config.email, billing: config.billing, ...await balance(config.key) };
    },
    sync: async () => ({ status: 'done', ...await writeModels(needConfig(), options) }),
    groups: async () => billingGroups(await plaza()),
    test: () => test(options),
    recharge: () => {
      const url = `${BASE}/#app/recharge`;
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
