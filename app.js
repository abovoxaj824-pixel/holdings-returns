(() => {
  const STORE = "shera.holdings.v1";
  const QUOTE_STORE = "shera.quotes.v1";
  const PREF_STORE = "shera.prefs.v1";
  const EXTRA_STORE = "shera.extra.v1";
  const UNDO_STORE = "shera.undo.v1";
  const TYPE_LABEL = { stock: "股票", etf: "场内基金", fund: "场外基金" };
  const TYPE_ALIAS = {
    stock: "stock", "股票": "stock", gp: "stock",
    etf: "etf", "场内基金": "etf", "场内": "etf", ETF: "etf", lof: "etf", LOF: "etf",
    fund: "fund", "场外基金": "fund", "基金": "fund", "场外": "fund"
  };
  const SORTS = [["default", "默认"], ["pnl", "盈亏"], ["value", "市值"], ["name", "名称"]];

  const $ = (id) => document.getElementById(id);
  const splash = $("splash");
  const listEl = $("list");
  const emptyEl = $("empty");
  const summaryEl = $("summary");
  const bannerEl = $("banner");
  const sheet = $("sheet");
  const form = $("sheetForm");
  const sheetError = $("sheetError");

  let holdings = loadHoldings();
  let quotes = loadQuotes();
  let prefs = loadPrefs();
  let extra = loadExtra();
  let refreshing = false;
  let editingId = null;
  let ndxQuote = null;
  let collapsed = new Set(prefs.collapsed || []);

  function blankExtra() {
    return { groups: [], cash: null, closings: [], reviews: [], snapshots: [], plans: [], past: 0 };
  }

  function loadHoldings() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE) || "null");
      if (raw && Array.isArray(raw.holdings)) return raw.holdings.filter(validHolding).map(normalizeLoaded);
    } catch (e) {}
    return [];
  }

  function normalizeLoaded(h) {
    return {
      id: h.id || uid(), type: h.type, code: String(h.code), name: String(h.name || h.code),
      shares: Number(h.shares), cost: Number(h.cost), group: typeof h.group === "string" ? h.group : ""
    };
  }

  function loadQuotes() {
    try {
      const raw = JSON.parse(localStorage.getItem(QUOTE_STORE) || "{}");
      return raw && typeof raw === "object" ? raw : {};
    } catch (e) { return {}; }
  }

  function loadPrefs() {
    try {
      const raw = JSON.parse(localStorage.getItem(PREF_STORE) || "{}");
      return {
        masked: !!raw.masked,
        sort: SORTS.some((x) => x[0] === raw.sort) ? raw.sort : "default",
        collapsed: Array.isArray(raw.collapsed) ? raw.collapsed : []
      };
    } catch (e) { return { masked: false, sort: "default", collapsed: [] }; }
  }

  function loadExtra() {
    try {
      const raw = JSON.parse(localStorage.getItem(EXTRA_STORE) || "null");
      if (!raw || typeof raw !== "object") return blankExtra();
      return {
        groups: Array.isArray(raw.groups) ? raw.groups.filter((g) => typeof g === "string" && g) : [],
        cash: Number.isFinite(raw.cash) ? Number(raw.cash) : null,
        closings: Array.isArray(raw.closings) ? raw.closings : [],
        reviews: Array.isArray(raw.reviews) ? raw.reviews : [],
        snapshots: Array.isArray(raw.snapshots) ? raw.snapshots : [],
        plans: Array.isArray(raw.plans) ? raw.plans : [],
        past: Number.isFinite(raw.past) ? Number(raw.past) : 0
      };
    } catch (e) { return blankExtra(); }
  }

  function saveHoldings() {
    localStorage.setItem(STORE, JSON.stringify({
      version: 1,
      holdings: holdings.map((h) => ({
        id: h.id, type: h.type, code: h.code, name: h.name,
        shares: h.shares, cost: h.cost, group: h.group || ""
      }))
    }));
  }
  function saveQuotes() { localStorage.setItem(QUOTE_STORE, JSON.stringify(quotes)); }
  function savePrefs() {
    prefs.collapsed = Array.from(collapsed);
    localStorage.setItem(PREF_STORE, JSON.stringify(prefs));
  }
  function saveExtra() { localStorage.setItem(EXTRA_STORE, JSON.stringify(extra)); }

  function pushUndo() {
    try { localStorage.setItem(UNDO_STORE, JSON.stringify({ holdings: holdings, extra: extra })); } catch (e) {}
  }

  function undoLast() {
    const raw = localStorage.getItem(UNDO_STORE);
    if (!raw) { alert("暂无可撤销的修改"); return; }
    if (!confirm("恢复到上次修改前？")) return;
    try {
      const data = JSON.parse(raw);
      holdings = (data.holdings || []).filter(validHolding).map(normalizeLoaded);
      extra = Object.assign(blankExtra(), data.extra || {});
      saveHoldings(); saveExtra();
      localStorage.removeItem(UNDO_STORE);
      closeSheet(); render(); refreshQuotes();
    } catch (e) { alert("撤销数据无效"); }
  }

  function validHolding(h) {
    return h && TYPE_LABEL[h.type] && /^\d{6}$/.test(String(h.code)) && Number(h.shares) > 0 && Number(h.cost) >= 0;
  }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function esc(value) {
    return String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
  }
  function money(n) {
    if (!Number.isFinite(n)) return "—";
    if (prefs.masked) return "••••";
    return (Math.abs(n) < 0.005 ? 0 : n).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function signed(n) {
    if (!Number.isFinite(n)) return "—";
    if (prefs.masked) return "••••";
    const v = Math.abs(n) < 0.005 ? 0 : n;
    const body = Math.abs(v).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (v > 0 ? "+" : v < 0 ? "-" : "") + body;
  }
  function pct(n) {
    if (!Number.isFinite(n)) return "—";
    const v = Math.abs(n) < 0.00005 ? 0 : n * 100;
    return (v > 0 ? "+" : "") + v.toFixed(2) + "%";
  }
  function tone(n) {
    if (!Number.isFinite(n) || Math.abs(n) < 0.005) return "";
    return n > 0 ? "pos" : "neg";
  }
  function priceText(n, type) {
    if (!Number.isFinite(n)) return "—";
    if (prefs.masked) return "••••";
    const digits = type === "stock" ? 2 : 4;
    return n.toLocaleString("zh-CN", { minimumFractionDigits: digits, maximumFractionDigits: 4 });
  }
  function quoteKey(h) { return h.type + ":" + h.code; }

  function beijingNow() {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
      weekday: "short", hourCycle: "h23"
    }).formatToParts(new Date());
    const get = (type) => parts.find((p) => p.type === type).value;
    return {
      date: get("year") + "-" + get("month") + "-" + get("day"),
      time: get("hour") + ":" + get("minute") + ":" + get("second"),
      weekday: get("weekday"),
      hm: get("hour") + ":" + get("minute")
    };
  }
  function marketOpen(now) {
    now = now || beijingNow();
    if (["Sat", "Sun"].includes(now.weekday)) return false;
    return (now.hm >= "09:30" && now.hm <= "11:30") || (now.hm >= "13:00" && now.hm <= "15:00");
  }
  function sessionDay(now) {
    now = now || beijingNow();
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date(Date.now() - 570 * 60000));
    const get = (type) => parts.find((p) => p.type === type).value;
    const d = get("year") + "-" + get("month") + "-" + get("day");
    return { d: d, label: d === now.date ? "今日" : "昨日" };
  }
  function exchangeSymbol(code) {
    if (/^(92|4|8)/.test(code)) return "bj" + code;
    if (/^(5|6|9)/.test(code)) return "sh" + code;
    return "sz" + code;
  }
  function tencentSymbol(h) { return h.type === "fund" ? "s_jj" + h.code : exchangeSymbol(h.code); }
  function kindLabel(kind) {
    if (kind === "intraday") return "盘中价格";
    if (kind === "close") return "收盘价";
    if (kind === "nav") return "日净值";
    return "行情";
  }

  function parseTencentPayload(text) {
    const out = {};
    const re = /v_([A-Za-z0-9_]+)="([^"]*)"/g;
    let match;
    while ((match = re.exec(text))) out[match[1]] = match[2].split("~");
    return out;
  }
  function decodeMaybeGbk(buffer) {
    const bytes = new Uint8Array(buffer);
    try { return new TextDecoder("gbk").decode(bytes); }
    catch (e) { return new TextDecoder("utf-8").decode(bytes); }
  }
  async function fetchTencent(symbols) {
    if (!symbols.length) return {};
    const url = "https://qt.gtimg.cn/q=" + symbols.join(",");
    try {
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("tencent http");
      const parsed = parseTencentPayload(decodeMaybeGbk(await res.arrayBuffer()));
      if (Object.keys(parsed).length) return parsed;
    } catch (e) {}
    return loadTencentScript(symbols);
  }
  function loadTencentScript(symbols) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const timer = setTimeout(() => { cleanup(); reject(new Error("tencent timeout")); }, 8000);
      function cleanup() { clearTimeout(timer); script.remove(); }
      script.charset = "gbk";
      script.src = "https://qt.gtimg.cn/q=" + symbols.join(",") + "&_=" + Date.now();
      script.onload = () => {
        const out = {};
        for (const symbol of symbols) {
          const value = window["v_" + symbol];
          if (typeof value === "string" && value) out[symbol] = value.split("~");
        }
        cleanup(); resolve(out);
      };
      script.onerror = () => { cleanup(); reject(new Error("tencent script")); };
      document.head.appendChild(script);
    });
  }
  async function fetchIfzq(symbol) {
    const url = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param=" + symbol + ",day,,,1,qfq";
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("ifzq http");
    const data = await res.json();
    const qt = data && data.data && data.data[symbol] && data.data[symbol].qt && data.data[symbol].qt[symbol];
    if (!Array.isArray(qt) || qt.length < 31) throw new Error("ifzq empty");
    return qt;
  }
  async function fetchFundNav(codes) {
    if (!codes.length) return {};
    const url = "https://fundmobapi.eastmoney.com/FundMNewApi/FundMNFInfo?pageIndex=1&pageSize=" +
      Math.max(codes.length, 1) +
      "&plat=Android&appType=ttjj&product=EFund&Version=1&deviceid=wap&Fcodes=" + codes.join(",");
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("eastmoney http");
    const data = await res.json();
    const out = {};
    for (const row of data.Datas || []) out[row.FCODE] = row;
    return out;
  }
  function stockQuoteFromFields(fields, now) {
    const price = Number(fields[3]);
    const prev = Number(fields[4]);
    const stamp = String(fields[30] || "");
    if (!(price > 0) || !/^\d{14}$/.test(stamp)) return null;
    const date = stamp.slice(0, 4) + "-" + stamp.slice(4, 6) + "-" + stamp.slice(6, 8);
    const time = stamp.slice(8, 10) + ":" + stamp.slice(10, 12) + ":" + stamp.slice(12, 14);
    const kind = marketOpen(now) && date === now.date ? "intraday" : "close";
    const dayChange = prev > 0 ? price - prev : Number(fields[31]);
    const dayPct = prev > 0 ? price / prev - 1 : Number(fields[32]) / 100;
    return {
      ok: true, name: fields[1] || "", price: price, prev: prev > 0 ? prev : null,
      dayChange: Number.isFinite(dayChange) ? dayChange : null,
      dayPct: Number.isFinite(dayPct) ? dayPct : null,
      date: date, time: time, kind: kind, source: "腾讯行情", fetchedAt: Date.now()
    };
  }
  function fundQuoteFromTencent(fields) {
    const nav = Number(fields[3]);
    const rawDate = String(fields[2] || "");
    if (!(nav > 0) || !/^\d{8}$/.test(rawDate)) return null;
    const dayPct = Number(fields[5]);
    const dayChange = Number(fields[6]);
    return {
      ok: true, name: fields[1] || "", price: nav,
      prev: Number.isFinite(dayChange) ? nav - dayChange : null,
      dayChange: Number.isFinite(dayChange) ? dayChange : null,
      dayPct: Number.isFinite(dayPct) ? dayPct / 100 : null,
      date: rawDate.slice(0, 4) + "-" + rawDate.slice(4, 6) + "-" + rawDate.slice(6, 8),
      time: "", kind: "nav", source: "腾讯基金", fetchedAt: Date.now()
    };
  }
  function fundQuoteFromEastmoney(row) {
    if (!row) return null;
    const name = row.SHORTNAME || "";
    const nav = Number(row.NAV);
    const date = row.PDATE || "";
    if (/货币/.test(name) && !(nav >= 0.99 && nav <= 1.01)) return null;
    if (!(nav > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
    const dayPct = Number(row.NAVCHGRT);
    return {
      ok: true, name: name, price: nav,
      prev: Number.isFinite(dayPct) ? nav / (1 + dayPct / 100) : null,
      dayChange: Number.isFinite(dayPct) ? nav - nav / (1 + dayPct / 100) : null,
      dayPct: Number.isFinite(dayPct) ? dayPct / 100 : null,
      date: date, time: "", kind: "nav", source: "天天基金", fetchedAt: Date.now()
    };
  }
  async function lookupQuote(type, code) {
    const holding = { type: type, code: code };
    const now = beijingNow();
    const symbol = tencentSymbol(holding);
    let tencent = {};
    try { tencent = await fetchTencent([symbol]); } catch (e) {}
    if (type === "fund") {
      const quote = fundQuoteFromTencent(tencent[symbol] || []);
      if (quote) return quote;
      try {
        const eastmoney = await fetchFundNav([code]);
        return fundQuoteFromEastmoney(eastmoney[code]);
      } catch (e) { return null; }
    }
    let quote = stockQuoteFromFields(tencent[symbol] || [], now);
    if (quote) return quote;
    try { return stockQuoteFromFields(await fetchIfzq(exchangeSymbol(code)), now); }
    catch (e) { return null; }
  }
  async function refreshNdx() {
    try {
      const parsed = await fetchTencent(["usNDX"]);
      const fields = parsed.usNDX;
      if (!fields || !fields.length) throw new Error("empty");
      const price = Number(fields[3]);
      const prev = Number(fields[4]);
      const dayPct = prev > 0 ? price / prev - 1 : Number(fields[32]) / 100;
      if (!(price > 0)) throw new Error("bad");
      ndxQuote = { ok: true, name: fields[1] || "纳斯达克100", price: price, dayPct: Number.isFinite(dayPct) ? dayPct : null, source: "腾讯行情" };
    } catch (e) { ndxQuote = { ok: false }; }
  }
  function recordSnapshot(totalValue, cost, pnl) {
    if (!(totalValue > 0)) return;
    const d = beijingNow().date;
    const row = { d: d, value: +totalValue.toFixed(2), cost: +cost.toFixed(2), pnl: pnl == null ? null : +pnl.toFixed(2), cash: extra.cash };
    const list = extra.snapshots.filter((s) => s.d !== d);
    list.push(row);
    list.sort((a, b) => a.d.localeCompare(b.d));
    extra.snapshots = list.slice(-400);
    saveExtra();
  }
  async function refreshQuotes() {
    if (!holdings.length) { render(); return; }
    if (refreshing) return;
    refreshing = true;
    $("refresh").textContent = "更新中";
    render();
    const now = beijingNow();
    const symbols = Array.from(new Set(holdings.map(tencentSymbol)));
    let tencent = {};
    let tencentError = "";
    try { tencent = await fetchTencent(symbols); }
    catch (err) { tencentError = err.message || "腾讯行情失败"; }

    const missingStocks = holdings.filter((h) => h.type !== "fund" && !stockQuoteFromFields(tencent[tencentSymbol(h)] || [], now));
    await Promise.all(missingStocks.map(async (h) => {
      try { tencent[tencentSymbol(h)] = await fetchIfzq(exchangeSymbol(h.code)); } catch (e) {}
    }));

    const missingFunds = holdings.filter((h) => h.type === "fund" && !fundQuoteFromTencent(tencent["s_jj" + h.code] || []));
    let eastmoney = {};
    if (missingFunds.length) {
      try { eastmoney = await fetchFundNav(missingFunds.map((h) => h.code)); } catch (e) {}
    }

    let failed = 0, totalValue = 0, costPriced = 0, priced = 0;
    for (const h of holdings) {
      const key = quoteKey(h);
      let quote = null;
      if (h.type === "fund") quote = fundQuoteFromTencent(tencent["s_jj" + h.code] || []) || fundQuoteFromEastmoney(eastmoney[h.code]);
      else quote = stockQuoteFromFields(tencent[tencentSymbol(h)] || [], now);
      if (quote) {
        quotes[key] = quote;
        if (quote.name && (!h.name || h.name === h.code)) h.name = quote.name;
        totalValue += Number(h.shares) * quote.price;
        costPriced += Number(h.cost);
        priced += 1;
      } else {
        failed += 1;
        const prev = quotes[key];
        quotes[key] = prev && prev.ok
          ? Object.assign({}, prev, { stale: true, error: "刷新失败，仍显示上次行情" })
          : { ok: false, error: tencentError || "行情获取失败", fetchedAt: Date.now() };
      }
    }
    await refreshNdx();
    saveHoldings(); saveQuotes();
    if (priced) recordSnapshot(totalValue, costPriced, totalValue - costPriced);
    refreshing = false;
    $("refresh").textContent = "刷新";
    $("freshness").dataset.failed = String(failed);
    render();
  }
  function position(h) {
    const q = quotes[quoteKey(h)];
    const shares = Number(h.shares);
    const cost = Number(h.cost);
    if (!q || !q.ok || !(q.price > 0)) {
      return { quote: q, value: null, pnl: null, rate: null, dayPnl: null, dayPct: null, dayReady: false };
    }
    const value = shares * q.price;
    const pnl = value - cost;
    const session = sessionDay();
    let dayReady = false, dayPnl = null, dayPct = null;
    if (h.type === "fund") {
      if (q.date === session.d && Number.isFinite(q.dayChange)) {
        dayReady = true; dayPnl = shares * q.dayChange; dayPct = q.dayPct;
      }
    } else if (Number.isFinite(q.dayChange)) {
      dayReady = true; dayPnl = shares * q.dayChange; dayPct = q.dayPct;
    }
    return { quote: q, value: value, pnl: pnl, rate: cost > 0 ? pnl / cost : null, dayPnl: dayPnl, dayPct: dayPct, dayReady: dayReady };
  }

  function ensureGroups() {
    const names = new Set(extra.groups);
    for (const h of holdings) {
      if (h.group && !names.has(h.group)) { names.add(h.group); extra.groups.push(h.group); }
    }
  }
  function orderedGroupNames() {
    ensureGroups();
    const used = new Set(holdings.map((h) => h.group || ""));
    const named = extra.groups.filter((g) => used.has(g));
    const rest = Array.from(used).filter((g) => g && !named.includes(g));
    const list = named.concat(rest);
    if (used.has("")) list.push("");
    return list.length ? list : [""];
  }
  function sortedHoldings() {
    const rows = holdings.slice();
    if (prefs.sort === "name") rows.sort((a, b) => String(a.name || a.code).localeCompare(String(b.name || b.code), "zh-CN"));
    else if (prefs.sort === "value") rows.sort((a, b) => (position(b).value ?? -Infinity) - (position(a).value ?? -Infinity));
    else if (prefs.sort === "pnl") rows.sort((a, b) => (position(b).pnl ?? -Infinity) - (position(a).pnl ?? -Infinity));
    return rows;
  }
  function assetKind(h) { return h.type === "stock" ? "stock" : "fund"; }
  function closedProfit() {
    return (extra.closings || []).reduce((s, x) => s + Number(x.value || 0), 0) + (Number(extra.past) || 0);
  }

  function render() {
    const has = holdings.length > 0;
    emptyEl.hidden = has;
    summaryEl.hidden = !has;
    ensureGroups();
    if (!has) {
      listEl.innerHTML = "";
      bannerEl.hidden = true;
      $("ndxBox").hidden = true;
      $("cashLine").hidden = true;
      return;
    }

    let totalValue = 0, priced = 0, failed = 0, dayTotal = 0, dayCount = 0, dayPending = 0;
    const kinds = {
      fund: { value: 0, cost: 0, priced: 0, count: 0 },
      stock: { value: 0, cost: 0, priced: 0, count: 0 }
    };
    const rows = sortedHoldings();
    for (const h of rows) {
      const p = position(h);
      const g = kinds[assetKind(h)];
      g.count += 1; g.cost += Number(h.cost);
      if (p.value != null) { totalValue += p.value; priced += 1; g.value += p.value; g.priced += 1; }
      else failed += 1;
      if (p.dayReady && p.dayPnl != null) { dayTotal += p.dayPnl; dayCount += 1; }
      else if (h.type === "fund") dayPending += 1;
    }

    const groupNames = orderedGroupNames();
    const showGroups = groupNames.some((g) => g) && groupNames.length > 1;
    let html = "";
    for (const gName of groupNames) {
      const items = rows.filter((h) => (h.group || "") === gName);
      if (!items.length) continue;
      if (showGroups) {
        let gv = 0, gc = 0, gp = 0, gn = 0;
        for (const h of items) {
          const p = position(h);
          if (p.value != null) { gv += p.value; gc += Number(h.cost); gp += p.pnl; gn += 1; }
        }
        const open = !collapsed.has(gName);
        html += '<button type="button" class="group-head" data-group="' + esc(gName) + '">' +
          '<span><b>' + esc(gName || "未分区") + '</b> <small>' + items.length + ' 只</small></span>' +
          '<small class="' + tone(gn ? gp : null) + '">' + (gn ? money(gv) : "—") + " · " + (gn ? pct(gc ? gp / gc : null) : "") + "</small></button>";
        if (!open) continue;
      }
      html += items.map((h) => {
        const p = position(h);
        const q = p.quote;
        const pending = refreshing && !(q && q.ok);
        const kind = q && q.ok ? kindLabel(q.kind) : pending ? "等待行情" : "行情失败";
        const when = q && q.ok
          ? (q.time ? q.date.slice(5) + " " + q.time.slice(0, 5) : "净值日 " + q.date.slice(5))
          : pending ? "正在获取行情" : ((q && q.error) || "等待行情");
        const stale = q && q.stale ? " · 上次行情" : "";
        const failClass = !pending && q && !q.ok ? " fail" : "";
        let dayText = "";
        if (h.type === "fund") {
          if (p.dayReady && p.dayPct != null) dayText = "日涨跌 " + pct(p.dayPct);
          else if (q && q.ok) dayText = "净值日 " + q.date.slice(5) + " · 等待更新";
        } else if (p.dayPct != null) dayText = "今日 " + pct(p.dayPct);
        return '<button type="button" class="item" data-id="' + esc(h.id) + '">' +
          '<div class="left"><b>' + esc(h.name || h.code) + '</b>' +
          '<small class="' + failClass + '">' + esc(TYPE_LABEL[h.type]) + " " + esc(h.code) + " · " + esc(kind) + esc(stale) + "</small>" +
          "<small>" + esc(when) + (q && q.ok ? " · " + priceText(q.price, h.type) : "") + "</small>" +
          "<small>成本 " + money(h.cost) + (dayText ? " · " + dayText : "") + "</small></div>" +
          '<div class="right"><b>' + (p.value == null ? "—" : money(p.value)) + "</b>" +
          '<small class="' + tone(p.pnl) + '">' + (p.pnl == null ? "—" : signed(p.pnl)) + "</small>" +
          '<small class="' + tone(p.rate) + '">' + (p.rate == null ? "—" : pct(p.rate)) + "</small></div></button>";
      }).join("");
    }
    listEl.innerHTML = html;

    const pricedHoldings = holdings.filter((h) => position(h).value != null);
    const costPriced = pricedHoldings.reduce((s, h) => s + Number(h.cost), 0);
    const pnl = priced ? totalValue - costPriced : null;
    $("totalValue").textContent = priced ? money(totalValue) : "—";
    $("totalPnl").className = "pnl " + tone(pnl);
    $("totalPnl").textContent = pnl == null ? "—" : signed(pnl) + "   " + pct(costPriced > 0 ? pnl / costPriced : null);

    const session = sessionDay();
    if (dayCount) {
      const onlyFunds = holdings.every((h) => h.type === "fund");
      const onlyStocks = holdings.every((h) => h.type === "stock");
      const label = onlyFunds ? session.label + "涨跌" : onlyStocks ? "今日变动" : session.label + " / 日涨跌";
      const pendingNote = dayPending ? " · 已统计 " + dayCount + "/" + (dayCount + dayPending) : "";
      $("todayPnl").className = "meta " + tone(dayTotal);
      $("todayPnl").textContent = label + " " + signed(dayTotal) + pendingNote;
    } else if (dayPending) {
      $("todayPnl").className = "meta";
      $("todayPnl").textContent = session.label + " · 等待净值更新";
    } else $("todayPnl").textContent = "";

    if (extra.cash != null && Number.isFinite(extra.cash)) {
      const assets = (priced ? totalValue : 0) + extra.cash;
      const ratio = assets > 0 && priced ? totalValue / assets : null;
      $("cashLine").hidden = false;
      $("cashLine").textContent = "现金 " + money(extra.cash) +
        (priced ? " · 总资产 " + money(assets) : "") +
        (ratio != null ? " · 仓位 " + (ratio * 100).toFixed(1) + "%" : "");
    } else $("cashLine").hidden = true;

    if (ndxQuote && ndxQuote.ok) {
      $("ndxBox").hidden = false;
      $("ndxBox").innerHTML = "<span>纳斯达克100</span><span><b class=\"" + tone(ndxQuote.dayPct) + "\">" +
        ndxQuote.price.toLocaleString("en-US", { maximumFractionDigits: 2 }) +
        '</b> <span class="' + tone(ndxQuote.dayPct) + '">' + pct(ndxQuote.dayPct) + "</span></span>";
    } else $("ndxBox").hidden = true;

    const both = kinds.fund.count && kinds.stock.count;
    $("splitTotals").hidden = !both;
    if (both) {
      $("splitTotals").innerHTML = "";
      const box = document.createElement("div");
      box.className = "split";
      box.innerHTML = ["fund", "stock"].map((key) => {
        const g = kinds[key];
        const gp = g.priced ? g.value - holdings.filter((h) => assetKind(h) === key && position(h).value != null).reduce((s, h) => s + Number(h.cost), 0) : null;
        return "<div><small>" + (key === "fund" ? "基金" : "股票") + "</small><b>" +
          (g.priced ? money(g.value) : "—") + '</b><small class="' + tone(gp) + '">' +
          (gp == null ? "—" : signed(gp)) + "</small></div>";
      }).join("");
      $("splitTotals").appendChild(box);
    }

    const now = beijingNow();
    const failCount = Number($("freshness").dataset.failed || failed);
    const closed = closedProfit();
    $("freshness").textContent = refreshing
      ? "正在更新行情…"
      : (prefs.masked ? "金额已隐藏 · " : "") + "刷新于 " + now.time.slice(0, 5) +
        (failCount ? " · " + failCount + " 只未更新" : "") +
        (closed ? " · 累计清仓 " + signed(closed) : "");

    if (!refreshing && failed) {
      bannerEl.hidden = false;
      bannerEl.textContent = priced ? "部分行情获取失败，未使用估算数字。" : "行情获取失败，没有显示估算价格。";
    } else bannerEl.hidden = true;
  }

  function openSheet(title, html, onSubmit, caption) {
    $("sheetTitle").textContent = title;
    sheetError.className = "error";
    sheetError.textContent = "";
    form.innerHTML = html + (onSubmit ? '<button class="solid">' + (caption || "保存") + "</button>" : "");
    form.onsubmit = (event) => {
      event.preventDefault();
      if (!onSubmit) return;
      try { onSubmit(); } catch (err) { sheetError.textContent = err.message || "无法保存"; }
    };
    if (!sheet.open) sheet.showModal();
  }
  function closeSheet() { if (sheet.open) sheet.close(); editingId = null; }

  function groupOptions(selected) {
    ensureGroups();
    return ['<option value="">未分区</option>'].concat(
      extra.groups.map((g) => '<option value="' + esc(g) + '"' + (g === selected ? " selected" : "") + ">" + esc(g) + "</option>")
    ).join("");
  }

  function holdingForm(h) {
    const type = h ? h.type : "fund";
    const q = h ? quotes[quoteKey(h)] : null;
    const quoteLine = q && q.ok
      ? '<p class="hint">' + esc(kindLabel(q.kind)) + " " + priceText(q.price, h.type) + " · " +
        esc(q.time ? q.date + " " + q.time : "净值日 " + q.date) + "</p>"
      : "";
    const held = h && q && q.ok ? +(Number(h.shares) * q.price).toFixed(2) : "";
    const profit = h && q && q.ok ? +(held - Number(h.cost)).toFixed(2) : "";
    return quoteLine +
      '<p class="hint">录入方式</p><div class="modes" id="entryModes">' +
      '<button type="button" data-mode="shares" class="sel">份额 / 成本</button>' +
      '<button type="button" data-mode="amount">持有金额 / 收益</button></div>' +
      '<label for="type">类型</label><select id="type">' +
      '<option value="fund"' + (type === "fund" ? " selected" : "") + ">场外基金</option>" +
      '<option value="etf"' + (type === "etf" ? " selected" : "") + ">场内基金 / ETF</option>" +
      '<option value="stock"' + (type === "stock" ? " selected" : "") + ">股票</option></select>" +
      '<label for="code">代码</label><div class="row">' +
      '<input id="code" inputmode="numeric" maxlength="6" value="' + esc(h ? h.code : "") + '" placeholder="6 位代码">' +
      '<button type="button" class="ghost" id="lookup" style="flex:0 0 auto;padding:0 8px">查询</button></div>' +
      '<label for="name">名称</label><input id="name" maxlength="40" value="' + esc(h ? h.name : "") + '" placeholder="可查询后自动填入">' +
      '<label for="group">分区</label><select id="group">' + groupOptions(h ? h.group || "" : "") + "</select>" +
      '<div id="modeShares"><label for="shares">份额 / 股数</label>' +
      '<input id="shares" type="number" step="any" min="0" value="' + (h ? esc(h.shares) : "") + '" placeholder="例如 1000">' +
      '<label for="cost">总成本（元）</label>' +
      '<input id="cost" type="number" step="any" min="0" value="' + (h ? esc(h.cost) : "") + '" placeholder="买入花费合计"></div>' +
      '<div id="modeAmount" hidden><label for="held">持有金额（元）</label>' +
      '<input id="held" type="number" step="any" min="0" value="' + (held !== "" ? esc(held) : "") + '" placeholder="当前市值">' +
      "<label>持有收益（元）</label><div class=\"row\">" +
      '<select id="sgn" class="sign"><option value="1">盈利</option><option value="-1"' +
      (profit !== "" && profit < 0 ? " selected" : "") + ">亏损</option></select>" +
      '<input id="profit" type="number" step="any" min="0" value="' + (profit !== "" ? esc(Math.abs(profit)) : "") + '" placeholder="可填正数"></div>' +
      '<p class="hint" id="estHint">成本 = 金额 − 收益；有行情时用金额 ÷ 价格估算份额。</p></div>' +
      (h ? '<button type="button" class="danger" id="removeHolding">删除这只持仓</button>' : "");
  }

  function setEntryMode(mode) {
    const sharesMode = mode === "shares";
    $("modeShares").hidden = !sharesMode;
    $("modeAmount").hidden = sharesMode;
    form.querySelectorAll("#entryModes [data-mode]").forEach((btn) => {
      btn.classList.toggle("sel", btn.dataset.mode === mode);
    });
  }

  function currentDraft() {
    return {
      type: $("type").value, code: $("code").value.trim(), name: $("name").value.trim(),
      group: $("group") ? $("group").value : "",
      shares: $("shares") ? $("shares").value.trim() : "",
      cost: $("cost") ? $("cost").value.trim() : "",
      held: $("held") ? $("held").value.trim() : "",
      profit: $("profit") ? $("profit").value.trim() : "",
      sgn: $("sgn") ? Number($("sgn").value) : 1,
      mode: $("modeAmount") && !$("modeAmount").hidden ? "amount" : "shares"
    };
  }

  async function lookupDraft() {
    const draft = currentDraft();
    if (!/^\d{6}$/.test(draft.code)) { sheetError.className = "error"; sheetError.textContent = "请输入 6 位代码"; return; }
    sheetError.className = "hint"; sheetError.textContent = "正在查询…";
    const quote = await lookupQuote(draft.type, draft.code);
    if (quote && quote.ok) {
      quotes[draft.type + ":" + draft.code] = quote; saveQuotes();
      if (!$("name").value.trim()) $("name").value = quote.name || "";
      sheetError.className = "hint";
      sheetError.textContent = kindLabel(quote.kind) + " " + priceText(quote.price, draft.type);
      updateEstHint();
    } else {
      sheetError.className = "error"; sheetError.textContent = "未找到行情，请核对类型和代码";
    }
  }

  function updateEstHint() {
    if (!$("estHint") || !$("held")) return;
    const draft = currentDraft();
    const held = Number(draft.held);
    const profitRaw = Number(draft.profit);
    const profit = Number.isFinite(profitRaw) ? draft.sgn * Math.abs(profitRaw) : NaN;
    const q = quotes[draft.type + ":" + draft.code];
    if (!(held > 0) || !Number.isFinite(profit)) {
      $("estHint").textContent = "成本 = 金额 − 收益；有行情时用金额 ÷ 价格估算份额。";
      return;
    }
    const cost = +(held - profit).toFixed(2);
    const shares = q && q.ok && q.price > 0 ? held / q.price : null;
    $("estHint").textContent = "成本约 " + cost.toFixed(2) + " 元" +
      (shares != null ? " · 份额约 " + shares.toFixed(2) : " · 请先查询行情以估算份额");
  }

  function saveDraft() {
    const draft = currentDraft();
    if (!TYPE_LABEL[draft.type]) throw new Error("请选择类型");
    if (!/^\d{6}$/.test(draft.code)) throw new Error("请输入 6 位代码");
    const q = quotes[draft.type + ":" + draft.code];
    let shares, cost;
    if (draft.mode === "amount") {
      const held = Number(draft.held);
      const profitRaw = Number(draft.profit);
      if (!(held > 0)) throw new Error("请填写持有金额");
      if (!Number.isFinite(profitRaw) || draft.profit === "") throw new Error("请填写持有收益");
      const profit = draft.sgn * Math.abs(profitRaw);
      cost = +(held - profit).toFixed(2);
      if (!(cost >= 0)) throw new Error("成本不能为负，请检查金额与收益");
      if (!(q && q.ok && q.price > 0)) throw new Error("还没有行情，请先点查询后再用金额换算份额");
      shares = held / q.price;
    } else {
      cost = Number(draft.cost);
      if (!(cost >= 0) || draft.cost === "") throw new Error("请填写总成本");
      shares = Number(draft.shares);
      if (!(shares > 0)) throw new Error("请填写份额");
    }
    const name = draft.name || (q && q.name) || draft.code;
    const group = draft.group || "";
    pushUndo();
    if (editingId) {
      const index = holdings.findIndex((h) => h.id === editingId);
      if (index < 0) throw new Error("持仓不存在");
      holdings[index] = Object.assign({}, holdings[index], { type: draft.type, code: draft.code, name: name, shares: shares, cost: cost, group: group });
    } else {
      if (holdings.find((h) => h.type === draft.type && h.code === draft.code)) throw new Error("已有相同代码，请打开原持仓编辑");
      holdings.push({ id: uid(), type: draft.type, code: draft.code, name: name, shares: shares, cost: cost, group: group });
    }
    if (group && !extra.groups.includes(group)) { extra.groups.push(group); saveExtra(); }
    saveHoldings(); closeSheet(); render(); refreshQuotes();
  }

  function openEditor(id) {
    const h = id ? holdings.find((x) => x.id === id) : null;
    editingId = h ? h.id : null;
    openSheet(h ? "编辑持仓" : "添加持仓", holdingForm(h), saveDraft, "保存");
    $("lookup").onclick = () => lookupDraft();
    form.querySelectorAll("#entryModes [data-mode]").forEach((btn) => {
      btn.onclick = () => setEntryMode(btn.dataset.mode);
    });
    if ($("held")) {
      $("held").oninput = updateEstHint;
      $("profit").oninput = updateEstHint;
      $("sgn").onchange = updateEstHint;
    }
    if (h) {
      $("removeHolding").onclick = () => {
        if (!confirm("删除这只持仓？")) return;
        pushUndo();
        holdings = holdings.filter((x) => x.id !== h.id);
        saveHoldings(); closeSheet(); render();
      };
    }
  }

  function parseType(value) {
    const key = String(value || "").trim();
    return TYPE_ALIAS[key] || TYPE_ALIAS[key.toLowerCase()] || "";
  }

  function normalizeHolding(raw) {
    const type = parseType(raw.type || raw["类型"] || raw.kind);
    const code = String(raw.code || raw["代码"] || raw.c || "").trim();
    const name = String(raw.name || raw["名称"] || raw.cName || "").trim();
    const shares = Number(raw.shares != null ? raw.shares : (raw["份额"] != null ? raw["份额"] : (raw.qty != null ? raw.qty : raw.q)));
    const cost = Number(raw.cost != null ? raw.cost : (raw["成本"] != null ? raw["成本"] : raw.b));
    const group = String(raw.group || raw["分区"] || "").trim();
    if (!type) throw new Error("缺少类型：请填写 股票、场内基金 或 场外基金");
    if (!/^\d{6}$/.test(code)) throw new Error("代码必须是 6 位数字：" + code);
    if (!(shares > 0)) throw new Error(code + " 的份额无效");
    if (!(cost >= 0) || Number.isNaN(cost)) throw new Error(code + " 的成本无效");
    return { id: uid(), type: type, code: code, name: name || code, shares: shares, cost: cost, group: group };
  }

  function cashFromInvest(data) {
    if (!Array.isArray(data.cash) || !data.cash.length) return null;
    let total = 0, any = false;
    for (const account of data.cash) {
      const hist = account && Array.isArray(account.h) ? account.h : [];
      if (!hist.length) continue;
      const last = hist[hist.length - 1];
      const bal = Number(Array.isArray(last) ? last[1] : last && last.v);
      if (Number.isFinite(bal)) { total += bal; any = true; }
    }
    return any ? +total.toFixed(2) : null;
  }

  function fromInvestBackup(data) {
    if (!data || data.version !== 1 || !Array.isArray(data.funds)) return null;
    const list = data.funds.map((fund) => {
      if (!fund || !/^\d{6}$/.test(String(fund.c || "")) || !Array.isArray(fund.lots) || !fund.lots.length) {
        throw new Error("Invest 备份中的基金记录不完整");
      }
      let shares = 0, cost = 0;
      for (const lot of fund.lots) {
        const q = Number(lot.q); const b = Number(lot.b);
        if (!Number.isFinite(q) || !Number.isFinite(b)) throw new Error("Invest 备份中的份额或成本无效");
        shares += q; cost += b;
      }
      if (!(shares > 0)) return null;
      return {
        id: uid(), type: "fund", code: String(fund.c), name: String(fund.name || fund.c),
        shares: shares, cost: cost, group: typeof fund.group === "string" ? fund.group : ""
      };
    }).filter(Boolean);

    const meta = {
      groups: Array.isArray(data.groups) ? data.groups.filter((g) => typeof g === "string" && g) : [],
      cash: cashFromInvest(data),
      closings: Array.isArray(data.closings) ? data.closings.map((x) => ({
        id: uid(), d: String(x.d || ""), value: Number(x.value), note: String(x.note || "")
      })).filter((x) => x.d && Number.isFinite(x.value) && x.value !== 0) : [],
      reviews: Array.isArray(data.reviews) ? data.reviews.map((r) => ({
        id: String(r.id || uid()), d: String(r.d || ""), title: String(r.title || ""), body: String(r.body || "")
      })).filter((r) => r.body.trim()) : [],
      plans: Array.isArray(data.plans) ? data.plans : [],
      past: Number.isFinite(data.past) ? Number(data.past) : 0
    };
    for (const h of list) if (h.group && !meta.groups.includes(h.group)) meta.groups.push(h.group);
    return { holdings: list, meta: meta };
  }

  function parseCsv(text) {
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (!lines.length) throw new Error("没有可导入的内容");
    const split = (line) => line.split(/[,，\t]/).map((cell) => cell.trim());
    let rows = lines.map(split);
    const head = rows[0].map((cell) => cell.toLowerCase());
    const keys = ["类型", "代码", "名称", "份额", "成本", "分区", "type", "code", "name", "shares", "cost", "group"];
    const hasHeader = head.some((cell) => keys.includes(cell));
    let map = null;
    if (hasHeader) {
      map = {};
      head.forEach((cell, i) => { map[cell] = i; });
      rows = rows.slice(1);
    }
    return rows.map((cols) => {
      if (map) {
        const get = function () {
          for (let i = 0; i < arguments.length; i++) if (map[arguments[i]] != null) return cols[map[arguments[i]]];
          return "";
        };
        return normalizeHolding({
          type: get("类型", "type"), code: get("代码", "code"), name: get("名称", "name"),
          shares: get("份额", "shares"), cost: get("成本", "cost"), group: get("分区", "group")
        });
      }
      if (cols.length < 4) throw new Error("每行至少需要：类型,代码,名称,份额,成本");
      const type = cols[0], code = cols[1];
      const name = cols.length === 4 ? "" : cols[2];
      const shares = cols.length === 4 ? cols[2] : cols[3];
      const cost = cols.length === 4 ? cols[3] : cols[4];
      const group = cols.length > 5 ? cols[5] : "";
      return normalizeHolding({ type: type, code: code, name: name, shares: shares, cost: cost, group: group });
    });
  }

  function parseImport(text) {
    const raw = String(text || "").trim();
    if (!raw) throw new Error("请粘贴内容或选择文件");
    if (raw[0] === "{" || raw[0] === "[") {
      const data = JSON.parse(raw);
      const invest = fromInvestBackup(data);
      if (invest) return invest;
      const list = Array.isArray(data) ? data : data.holdings;
      if (!Array.isArray(list)) throw new Error("无法识别该 JSON。请使用本应用备份、Invest 备份，或简易 holdings 格式");
      const holdingsList = list.map(normalizeHolding);
      const meta = {
        groups: Array.isArray(data.groups) ? data.groups : [],
        cash: Number.isFinite(data.cash) ? data.cash : null,
        closings: Array.isArray(data.closings) ? data.closings : [],
        reviews: Array.isArray(data.reviews) ? data.reviews : [],
        snapshots: Array.isArray(data.snapshots) ? data.snapshots : undefined,
        plans: Array.isArray(data.plans) ? data.plans : [],
        past: Number.isFinite(data.past) ? data.past : 0
      };
      return { holdings: holdingsList, meta: meta };
    }
    return { holdings: parseCsv(raw), meta: null };
  }

  function mergeHoldings(incoming, meta) {
    pushUndo();
    const next = holdings.slice();
    for (const item of incoming) {
      const index = next.findIndex((h) => h.type === item.type && h.code === item.code);
      if (index >= 0) next[index] = Object.assign({}, item, { id: next[index].id });
      else next.push(item);
    }
    holdings = next;
    if (meta) {
      if (meta.groups && meta.groups.length) {
        for (const g of meta.groups) if (g && !extra.groups.includes(g)) extra.groups.push(g);
      }
      if (meta.cash != null) extra.cash = meta.cash;
      if (meta.closings && meta.closings.length) extra.closings = meta.closings;
      if (meta.reviews && meta.reviews.length) extra.reviews = meta.reviews;
      if (meta.plans && meta.plans.length) extra.plans = meta.plans;
      if (Number.isFinite(meta.past)) extra.past = meta.past;
      if (Array.isArray(meta.snapshots)) extra.snapshots = meta.snapshots;
    }
    for (const h of holdings) if (h.group && !extra.groups.includes(h.group)) extra.groups.push(h.group);
    saveExtra(); saveHoldings();
  }

  function backupPayload() {
    return JSON.stringify({
      version: 1, app: "持仓收益",
      holdings: holdings.map((h) => ({
        type: TYPE_LABEL[h.type], code: h.code, name: h.name, shares: h.shares, cost: h.cost, group: h.group || ""
      })),
      groups: extra.groups, cash: extra.cash, closings: extra.closings, reviews: extra.reviews,
      snapshots: extra.snapshots, plans: extra.plans, past: extra.past
    }, null, 2);
  }

  function exportText() {
    const rows = [["类型", "代码", "名称", "份额", "成本", "分区"]].concat(
      holdings.map((h) => [TYPE_LABEL[h.type], h.code, h.name, h.shares, h.cost, h.group || ""])
    );
    return rows.map((cols) => cols.join(",")).join("\n");
  }

  function openImport() {
    openSheet("导入持仓",
      '<label class="file">选择文件<input id="file" type="file" accept=".json,.csv,.txt,application/json,text/csv,text/plain" hidden></label>' +
      '<label for="paste">或粘贴内容</label><textarea id="paste" spellcheck="false" placeholder="粘贴备份或简易表格"></textarea>' +
      "<details><summary>格式说明</summary>" +
      '<p class="hint">简易格式每行一只。类型：股票、场内基金、场外基金。可选分区列。</p>' +
      "<pre>类型,代码,名称,份额,成本,分区\n股票,600519,贵州茅台,100,150000,\n场外基金,000001,华夏成长混合,1000,1200,宽基</pre>" +
      '<p class="hint">也支持本应用备份，以及 Invest 账本备份（version 1，含 funds；会尽量保留分区、现金、清仓与笔记）。</p></details>',
      () => {
        const parsed = parseImport($("paste").value);
        if (!parsed.holdings.length) throw new Error("没有读到持仓");
        mergeHoldings(parsed.holdings, parsed.meta);
        closeSheet(); render(); refreshQuotes();
      }, "导入");
    $("file").onchange = async (event) => {
      const file = event.target.files && event.target.files[0];
      if (!file) return;
      $("paste").value = await file.text();
    };
  }

  function openExport() {
    if (!holdings.length && extra.cash == null && !(extra.closings || []).length) {
      openSheet("导出备份", '<p class="hint">还没有可导出的内容。</p>');
      return;
    }
    openSheet("导出备份",
      '<p class="hint">复制下面内容保存。以后可在导入里粘贴恢复。</p>' +
      '<textarea id="backup" spellcheck="false"></textarea>' +
      '<button type="button" class="ghost" id="selectBackup">全选</button>' +
      '<button type="button" class="ghost" id="downloadBackup">下载文件</button>' +
      '<details><summary>表格格式</summary><textarea id="csvBackup" spellcheck="false"></textarea></details>');
    $("backup").value = backupPayload();
    $("csvBackup").value = exportText();
    $("selectBackup").onclick = () => { $("backup").focus(); $("backup").select(); };
    $("downloadBackup").onclick = () => {
      const blob = new Blob([backupPayload()], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "持仓收益备份.json"; a.click();
      URL.revokeObjectURL(url);
    };
  }

  function openGroups() {
    ensureGroups();
    openSheet("分区管理",
      '<button type="button" class="menu-item" id="addGroup">＋ 新建分区<small>删除分区不会删持仓</small></button>' +
      (extra.groups.map((g, i) =>
        '<button type="button" class="list-row" data-gi="' + i + '"><span>' + esc(g) +
        "<small>" + holdings.filter((h) => h.group === g).length + " 只</small></span><span>编辑</span></button>"
      ).join("") || '<p class="hint">还没有分区。添加持仓时可选择，或在这里新建。</p>'));
    $("addGroup").onclick = () => editGroup(-1);
    form.querySelectorAll("[data-gi]").forEach((btn) => {
      btn.onclick = () => editGroup(Number(btn.dataset.gi));
    });
  }

  function editGroup(index) {
    const existing = index >= 0 ? extra.groups[index] : "";
    openSheet(index >= 0 ? "编辑分区" : "新建分区",
      '<label for="gname">名称</label><input id="gname" maxlength="20" value="' + esc(existing) + '" placeholder="例如 宽基">' +
      (index >= 0 ? '<button type="button" class="danger" id="dropGroup">删除分区</button>' : ""),
      () => {
        const name = $("gname").value.trim();
        if (!name) throw new Error("请填写分区名");
        if (extra.groups.includes(name) && name !== existing) throw new Error("已有同名分区");
        pushUndo();
        if (index >= 0) {
          const old = extra.groups[index];
          extra.groups[index] = name;
          for (const h of holdings) if (h.group === old) h.group = name;
          saveHoldings();
        } else extra.groups.push(name);
        saveExtra(); openGroups(); render();
      }, "保存");
    if (index >= 0) {
      $("dropGroup").onclick = () => {
        if (!confirm("删除分区「" + existing + "」？持仓会保留并变为未分区。")) return;
        pushUndo();
        extra.groups.splice(index, 1);
        for (const h of holdings) if (h.group === existing) h.group = "";
        saveHoldings(); saveExtra(); openGroups(); render();
      };
    }
  }

  function openCash() {
    openSheet("现金余额",
      '<p class="hint">可选。填写后首页会显示现金、总资产和仓位比例。不连接银行。</p>' +
      '<label for="cash">现金（元）</label>' +
      '<input id="cash" type="number" step="any" min="0" value="' + (extra.cash != null ? esc(extra.cash) : "") + '" placeholder="可不填">' +
      (extra.cash != null ? '<button type="button" class="danger" id="clearCash">清除现金</button>' : ""),
      () => {
        const raw = $("cash").value.trim();
        pushUndo();
        if (!raw) extra.cash = null;
        else {
          const n = Number(raw);
          if (!(n >= 0) || !Number.isFinite(n)) throw new Error("请填写有效金额");
          extra.cash = +n.toFixed(2);
        }
        saveExtra(); closeSheet(); render();
      }, "保存");
    if ($("clearCash")) {
      $("clearCash").onclick = () => {
        pushUndo(); extra.cash = null; saveExtra(); closeSheet(); render();
      };
    }
  }

  function openCurve() {
    const snaps = extra.snapshots || [];
    let body;
    if (snaps.length < 2) {
      body = '<div class="chart-empty">收益曲线需要至少两个交易日的本机快照。刷新行情后会按日记录，不会编造历史。</div>';
    } else {
      const values = snaps.map((s) => s.pnl).filter((v) => Number.isFinite(v));
      const min = Math.min.apply(null, values);
      const max = Math.max.apply(null, values);
      const span = Math.max(max - min, 1);
      const w = 320, h = 140, pad = 8;
      const pts = snaps.map((s, i) => {
        const x = pad + (i / (snaps.length - 1)) * (w - pad * 2);
        const y = pad + (1 - ((s.pnl - min) / span)) * (h - pad * 2);
        return x + "," + y;
      });
      const first = snaps[0], last = snaps[snaps.length - 1];
      const delta = Number.isFinite(first.pnl) && Number.isFinite(last.pnl) ? last.pnl - first.pnl : null;
      body = '<p class="hint">' + esc(first.d) + " → " + esc(last.d) + " · " + snaps.length + " 个交易日快照</p>" +
        '<svg class="chart" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none">' +
        '<polyline fill="none" stroke="#d42426" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" points="' +
        pts.join(" ") + '"></polyline></svg>' +
        '<p class="meta">区间浮盈变化 ' + (delta == null ? "—" : signed(delta)) +
        " · 最新浮盈 " + (last.pnl == null ? "—" : signed(last.pnl)) + "</p>";
    }
    openSheet("收益曲线", body + '<p class="hint">曲线只使用本机在刷新行情时记下的快照，不从别处回填历史。</p>');
  }

  function openClosings() {
    const rows = extra.closings || [];
    openSheet("清仓记录",
      '<button type="button" class="menu-item" id="addClose">＋ 新增记录<small>不影响当前持仓市值</small></button>' +
      (rows.map((x, i) =>
        '<button type="button" class="list-row" data-ci="' + i + '"><span>' +
        esc(x.note || (x.value > 0 ? "清仓盈利" : "清仓亏损")) +
        "<small>" + esc(x.d) + '</small></span><b class="' + tone(x.value) + '">' + signed(x.value) + "</b></button>"
      ).join("") || '<p class="hint">还没有清仓记录。</p>') +
      '<p class="hint">个人累计 ' + signed(closedProfit()) +
      (extra.past ? "（含未注明日期 " + signed(extra.past) + "）" : "") + "</p>");
    $("addClose").onclick = () => editClosing(-1);
    form.querySelectorAll("[data-ci]").forEach((btn) => {
      btn.onclick = () => editClosing(Number(btn.dataset.ci));
    });
  }

  function editClosing(index) {
    const x = index >= 0 ? extra.closings[index] : null;
    openSheet(x ? "编辑清仓" : "新增清仓",
      '<label for="direction">类型</label><select id="direction"><option value="1">盈利</option>' +
      '<option value="-1"' + (x && x.value < 0 ? " selected" : "") + ">亏损</option></select>" +
      '<label for="amount">金额（元，填正数）</label>' +
      '<input id="amount" type="number" step="any" min="0" value="' + (x ? esc(Math.abs(x.value)) : "") + '">' +
      '<label for="closedOn">日期</label>' +
      '<input id="closedOn" type="date" value="' + esc(x ? x.d : beijingNow().date) + '" max="' + esc(beijingNow().date) + '">' +
      '<label for="memo">备注</label><input id="memo" maxlength="40" value="' + esc(x ? x.note : "") + '" placeholder="可选">' +
      (x ? '<button type="button" class="danger" id="removeClose">删除</button>' : ""),
      () => {
        const amount = Number($("amount").value);
        const d = $("closedOn").value;
        if (!(amount > 0)) throw new Error("请填写正数金额");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("请填写日期");
        pushUndo();
        const row = { id: x ? x.id : uid(), d: d, value: Number($("direction").value) * amount, note: $("memo").value.trim() };
        if (x) extra.closings[index] = row; else extra.closings.push(row);
        saveExtra(); openClosings(); render();
      }, "保存");
    if (x) {
      $("removeClose").onclick = () => {
        if (!confirm("删除这条清仓记录？")) return;
        pushUndo(); extra.closings.splice(index, 1); saveExtra(); openClosings(); render();
      };
    }
  }

  function openNotes() {
    const rows = extra.reviews || [];
    openSheet("复盘笔记",
      '<button type="button" class="menu-item" id="addNote">＋ 新建笔记</button>' +
      (rows.map((r, i) =>
        '<button type="button" class="list-row" data-ni="' + i + '"><span>' + esc(r.title || "笔记") +
        "<small>" + esc(r.d || "") + "</small></span><span>查看</span></button>"
      ).join("") || '<p class="hint">还没有笔记。从 Invest 备份导入时会带过来。</p>'));
    $("addNote").onclick = () => editNote(-1);
    form.querySelectorAll("[data-ni]").forEach((btn) => {
      btn.onclick = () => editNote(Number(btn.dataset.ni));
    });
  }

  function editNote(index) {
    const r = index >= 0 ? extra.reviews[index] : null;
    openSheet(r ? "编辑笔记" : "新建笔记",
      '<label for="ntitle">标题</label><input id="ntitle" maxlength="40" value="' + esc(r ? r.title : "") + '">' +
      '<label for="ndate">日期</label><input id="ndate" type="date" value="' +
      esc(r && r.d ? r.d : beijingNow().date) + '" max="' + esc(beijingNow().date) + '">' +
      '<label for="nbody">内容</label><textarea id="nbody" required placeholder="记录思路，仅保存在本机">' +
      esc(r ? r.body : "") + "</textarea>" +
      (r ? '<button type="button" class="danger" id="removeNote">删除</button>' : ""),
      () => {
        const body = $("nbody").value.trim();
        if (!body) throw new Error("请填写内容");
        pushUndo();
        const row = {
          id: r ? r.id : uid(), title: $("ntitle").value.trim() || "笔记",
          d: $("ndate").value || beijingNow().date, body: body
        };
        if (r) extra.reviews[index] = row; else extra.reviews.unshift(row);
        saveExtra(); openNotes();
      }, "保存");
    if (r) {
      $("removeNote").onclick = () => {
        if (!confirm("删除这篇笔记？")) return;
        pushUndo(); extra.reviews.splice(index, 1); saveExtra(); openNotes();
      };
    }
  }

  function openPlans() {
    const plans = extra.plans || [];
    if (!plans.length) {
      openSheet("定投计划", '<p class="hint">当前没有从 Invest 导入的定投计划。本应用不做银行扣款和自动记账；若以后需要手动登记，再说一声即可。</p>');
      return;
    }
    openSheet("定投计划（只读）",
      '<p class="hint">以下来自 Invest 备份，仅供查看。Safari 版不做自动扣款与份额记账。</p>' +
      plans.map((p) => {
        const code = p.f || p.code || "";
        const amount = p.amount != null ? p.amount : "";
        const next = p.d || p.next || "";
        return '<div class="list-row"><span>计划<small>下次 ' + esc(String(next)) + " · 金额 " +
          esc(String(amount)) + "</small></span><span>" + esc(String(code)) + "</span></div>";
      }).join(""));
  }

  function openMenu() {
    openSheet("更多",
      '<button type="button" class="menu-item" id="menuImport">导入持仓<small>CSV / 本应用备份 / Invest 账本</small></button>' +
      '<button type="button" class="menu-item" id="menuExport">导出备份<small>复制或下载，便于换机恢复</small></button>' +
      '<button type="button" class="menu-item" id="menuGroups">分区管理<small>分组查看，删除分区保留持仓</small></button>' +
      '<button type="button" class="menu-item" id="menuCash">现金余额<small>可选，用于仓位比例</small></button>' +
      '<button type="button" class="menu-item" id="menuCurve">收益曲线<small>本机刷新行情后按日记录</small></button>' +
      '<button type="button" class="menu-item" id="menuClose">清仓记录<small>累计盈亏，不改当前持仓</small></button>' +
      '<button type="button" class="menu-item" id="menuNotes">复盘笔记<small>可选，放在菜单里</small></button>' +
      '<button type="button" class="menu-item" id="menuPlans">定投计划<small>导入后只读；不做自动记账</small></button>' +
      '<button type="button" class="menu-item" id="menuMask">' + (prefs.masked ? "显示金额" : "隐藏金额") +
      "<small>在别人面前先遮住数字</small></button>" +
      '<button type="button" class="menu-item" id="menuUndo">撤销上次修改<small>恢复到上一次增删改之前</small></button>' +
      '<p class="hint">排序</p><div class="sorts">' +
      SORTS.map((pair) =>
        '<button type="button" data-sort="' + pair[0] + '" class="' + (prefs.sort === pair[0] ? "sel" : "") + '">' + pair[1] + "</button>"
      ).join("") + "</div>");
    $("menuImport").onclick = openImport;
    $("menuExport").onclick = openExport;
    $("menuGroups").onclick = openGroups;
    $("menuCash").onclick = openCash;
    $("menuCurve").onclick = openCurve;
    $("menuClose").onclick = openClosings;
    $("menuNotes").onclick = openNotes;
    $("menuPlans").onclick = openPlans;
    $("menuMask").onclick = () => { prefs.masked = !prefs.masked; savePrefs(); closeSheet(); render(); };
    $("menuUndo").onclick = undoLast;
    form.querySelectorAll("[data-sort]").forEach((button) => {
      button.onclick = () => { prefs.sort = button.dataset.sort; savePrefs(); closeSheet(); render(); };
    });
  }

  function bind() {
    $("refresh").onclick = () => refreshQuotes();
    $("menuBtn").onclick = openMenu;
    $("addBtn").onclick = () => openEditor();
    $("emptyAdd").onclick = () => openEditor();
    $("emptyImport").onclick = openImport;
    $("closeSheet").onclick = closeSheet;
    listEl.addEventListener("click", (event) => {
      const groupBtn = event.target.closest("[data-group]");
      if (groupBtn) {
        const g = groupBtn.dataset.group;
        if (collapsed.has(g)) collapsed.delete(g); else collapsed.add(g);
        savePrefs(); render(); return;
      }
      const button = event.target.closest("[data-id]");
      if (button) openEditor(button.dataset.id);
    });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshQuotes(); });
    setInterval(() => { if (!document.hidden) refreshQuotes(); }, 20000);
  }

  function hideSplash() {
    splash.classList.add("hide");
    setTimeout(() => splash.remove(), 320);
  }

  try {
  bind();
  render();
  refreshQuotes();
  setTimeout(hideSplash, 900);
  window.__holdingsBoot = 'ok';
} catch (err) {
  window.__holdingsBoot = String(err && err.stack || err);
  console.error(err);
}
})();
