'use strict';

const state = {
  runtimeMode: 'local-api', // 'local-api' | 'browser-static'
  allPasses: [],
  safePasses: [],
  fixtures: [],
  fixtureCodeMap: new Map(),
  selectedPasses: new Set(),
  safeMode: false,
  currentFixtureFile: '',
};

const els = {
  versionBadge: document.getElementById('versionBadge'),
  modeBadge: document.getElementById('modeBadge'),
  saveLabel: document.getElementById('saveLabel'),
  fixtureSelect: document.getElementById('fixtureSelect'),
  fileInput: document.getElementById('fileInput'),
  btnModeFull: document.getElementById('btnModeFull'),
  btnModeSafe: document.getElementById('btnModeSafe'),
  btnRun: document.getElementById('btnRun'),
  passesContainer: document.getElementById('passesContainer'),
  inputCode: document.getElementById('inputCode'),
  outputCode: document.getElementById('outputCode'),
  btnClearInput: document.getElementById('btnClearInput'),
  btnCopy: document.getElementById('btnCopy'),
  btnDownload: document.getElementById('btnDownload'),
  saveFilename: document.getElementById('saveFilename'),
  btnSaveLocal: document.getElementById('btnSaveLocal'),
  verifyEnginePill: document.getElementById('verifyEnginePill'),
  verifyEntry: document.getElementById('verifyEntry'),
  verifyInputs: document.getElementById('verifyInputs'),
  verifyCaseBadge: document.getElementById('verifyCaseBadge'),
  btnDetectEntry: document.getElementById('btnDetectEntry'),
  btnFormatInputs: document.getElementById('btnFormatInputs'),
  btnVerify: document.getElementById('btnVerify'),
  verifyResult: document.getElementById('verifyResult'),
  statDuration: document.getElementById('statDuration'),
  statSize: document.getElementById('statSize'),
  statPasses: document.getElementById('statPasses'),
  statTotalOps: document.getElementById('statTotalOps'),
  statBreakdown: document.getElementById('statBreakdown'),
  toast: document.getElementById('toast'),
};

let toastTimer = null;

function showToast(message, isError = false) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden', 'error');
  if (isError) els.toast.classList.add('error');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 3200);
}

/**
 * 格式化展示任意 JS 返回值（精确区分 undefined / NaN / -0 / 字符串与对象）。
 */
function formatValuePreview(val) {
  if (val === undefined) return 'undefined';
  if (typeof val === 'number') {
    if (Number.isNaN(val)) return 'NaN';
    if (Object.is(val, -0)) return '-0';
    return String(val);
  }
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

/**
 * 从源码中探测第一个顶层入口函数名（优先匹配 function foo(...) 或 var/let/const foo = (function/fn/=>)）。
 */
function detectTopLevelEntryName(code) {
  const src = String(code || '');
  // 优先利用静态打包的 Babel Parser 做精准 AST 顶层探测
  if (window.SafeAstEngine && typeof window.SafeAstEngine.parseCode === 'function') {
    try {
      const ast = window.SafeAstEngine.parseCode(src);
      const body = ast?.program?.body || [];
      for (const node of body) {
        if (node.type === 'FunctionDeclaration' && node.id?.name) {
          return node.id.name;
        }
        if (node.type === 'VariableDeclaration') {
          for (const decl of node.declarations || []) {
            if (decl.id?.type === 'Identifier' && decl.init) {
              const initType = decl.init.type;
              if (
                initType === 'FunctionExpression'
                || initType === 'ArrowFunctionExpression'
                || initType === 'CallExpression'
              ) {
                return decl.id.name;
              }
            }
          }
        }
      }
    } catch {
      // 解析失败时降级到轻量正则探测
    }
  }

  const fnDecl = src.match(/^\s*(?:export\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/m);
  if (fnDecl) return fnDecl[1];

  const varFn = src.match(
    /^\s*(?:export\s+)?(?:var|let|const)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:\(?\s*function\b|\([^)]*\)\s*=>)/m,
  );
  if (varFn) return varFn[1];

  return '';
}

function updateCaseBadge() {
  if (!els.verifyCaseBadge) return;
  const raw = els.verifyInputs.value.trim();
  els.verifyCaseBadge.classList.remove('valid', 'invalid');
  if (!raw) {
    els.verifyCaseBadge.textContent = '默认 [[]]';
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every((row) => Array.isArray(row))) {
      els.verifyCaseBadge.classList.add('invalid');
      els.verifyCaseBadge.textContent = '需为非空二维数组';
      return;
    }
    els.verifyCaseBadge.classList.add('valid');
    els.verifyCaseBadge.textContent = `✓ ${parsed.length} 组用例`;
  } catch {
    els.verifyCaseBadge.classList.add('invalid');
    els.verifyCaseBadge.textContent = '✕ JSON 格式有误';
  }
}

function renderVerifyIdle({ title, detail, icon = '🛡️' }) {
  els.verifyResult.className = 'verify-stage is-idle';
  els.verifyResult.innerHTML = '';

  const wrap = document.createElement('div');
  wrap.className = 'verify-empty';

  const iconEl = document.createElement('span');
  iconEl.className = 'verify-empty-icon';
  iconEl.textContent = icon;

  const copy = document.createElement('div');
  copy.className = 'verify-empty-copy';

  const strong = document.createElement('strong');
  strong.textContent = title;

  const span = document.createElement('span');
  span.textContent = detail;

  copy.append(strong, span);
  wrap.append(iconEl, copy);
  els.verifyResult.append(wrap);
}

function renderVerifyReport(data, entryName) {
  const isOk = Boolean(data && data.verified);
  els.verifyResult.className = `verify-stage ${isOk ? 'ok' : 'fail'}`;
  els.verifyResult.innerHTML = '';

  const engineLabel = state.runtimeMode === 'browser-static'
    ? 'Web Worker 隔离沙箱'
    : 'node:vm 隔离沙箱';

  const caseResults = Array.isArray(data.caseResults) ? data.caseResults : [];
  const passedCount = caseResults.filter((c) => c.equal).length;
  const totalCount = caseResults.length || data.checkedCases || 0;

  // 顶部汇总栏
  const bar = document.createElement('div');
  bar.className = 'verify-summary-bar';

  const left = document.createElement('div');
  left.className = 'verify-summary-left';

  const title = document.createElement('span');
  title.className = 'verify-status-title';
  title.textContent = isOk
    ? `✅ 语义等价对拍通过 · ${totalCount} / ${totalCount} 组输出 100% 一致`
    : `❌ 语义对拍未通过${caseResults.length > 0 ? ` · 仅 ${passedCount} / ${totalCount} 组一致` : ''}`;

  const entryChip = document.createElement('span');
  entryChip.className = 'verify-meta-chip';
  entryChip.textContent = `ƒ ${entryName}`;

  left.append(title, entryChip);

  const right = document.createElement('div');
  right.className = 'verify-meta-chips';

  const engChip = document.createElement('span');
  engChip.className = 'verify-meta-chip';
  engChip.textContent = engineLabel;
  right.append(engChip);

  if (typeof data.durationMs === 'number') {
    const timeChip = document.createElement('span');
    timeChip.className = 'verify-meta-chip';
    timeChip.textContent = `${data.durationMs} ms`;
    right.append(timeChip);
  }

  bar.append(left, right);
  els.verifyResult.append(bar);

  // 逐用例对比表格
  if (caseResults.length > 0) {
    const tableWrap = document.createElement('div');
    tableWrap.className = 'verify-table-wrap';

    const table = document.createElement('table');
    table.className = 'verify-cases-table';

    const thead = document.createElement('thead');
    const headRow = document.createElement('tr');
    for (const label of ['用例', '输入参数 (args)', '混淆前输出', '反混淆后输出', '结论']) {
      const th = document.createElement('th');
      th.textContent = label;
      headRow.append(th);
    }
    thead.append(headRow);
    table.append(thead);

    const tbody = document.createElement('tbody');
    for (const row of caseResults) {
      const tr = document.createElement('tr');
      if (!row.equal) tr.className = 'case-mismatch';

      const tdIdx = document.createElement('td');
      const idxPill = document.createElement('span');
      idxPill.className = 'case-idx-pill';
      idxPill.textContent = `#${row.index}`;
      tdIdx.append(idxPill);

      const tdArgs = document.createElement('td');
      tdArgs.textContent = formatValuePreview(row.args);

      const tdBefore = document.createElement('td');
      tdBefore.className = 'case-val-before';
      tdBefore.textContent = formatValuePreview(row.before);

      const tdAfter = document.createElement('td');
      tdAfter.className = 'case-val-after';
      tdAfter.textContent = formatValuePreview(row.after);

      const tdStatus = document.createElement('td');
      const statusPill = document.createElement('span');
      statusPill.className = `case-status-pill ${row.equal ? 'pass' : 'diff'}`;
      statusPill.textContent = row.equal ? '✓ 一致' : '✕ 偏离';
      tdStatus.append(statusPill);

      tr.append(tdIdx, tdArgs, tdBefore, tdAfter, tdStatus);
      tbody.append(tr);
    }
    table.append(tbody);
    tableWrap.append(table);
    els.verifyResult.append(tableWrap);
    return;
  }

  // 运行期/语法错误诊断面板
  const errBox = document.createElement('div');
  errBox.className = 'verify-error-detail';
  errBox.textContent = data.error || '未知校验异常';

  if (String(data.error || '').includes('未找到入口函数')) {
    const hint = document.createElement('div');
    hint.className = 'verify-error-hint';
    hint.textContent = '💡 提示：点击右上角「✨ 自动识别入口」可自动匹配当前源码中的顶层入口函数名。';
    errBox.append(hint);
  }
  els.verifyResult.append(errBox);
}

function renderPasses() {
  els.passesContainer.innerHTML = '';
  for (const name of state.allPasses) {
    const label = document.createElement('label');
    label.className = 'pass-chip';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = name;
    cb.checked = state.selectedPasses.has(name);
    cb.addEventListener('change', () => {
      if (cb.checked) state.selectedPasses.add(name);
      else state.selectedPasses.delete(name);
      syncModeButtons();
    });
    const span = document.createElement('span');
    span.textContent = name;
    label.append(cb, span);
    els.passesContainer.append(label);
  }
}

function syncModeButtons() {
  const isFull = state.allPasses.length > 0
    && state.selectedPasses.size === state.allPasses.length
    && state.allPasses.every((p) => state.selectedPasses.has(p));
  const isSafe = state.safePasses.length > 0
    && state.selectedPasses.size === state.safePasses.length
    && state.safePasses.every((p) => state.selectedPasses.has(p));

  els.btnModeFull.classList.toggle('active', isFull);
  els.btnModeSafe.classList.toggle('active', isSafe);
  state.safeMode = isSafe && !isFull;
}

function setSelectedPasses(list) {
  state.selectedPasses = new Set(list);
  renderPasses();
  syncModeButtons();
}

function renderStats(data) {
  els.statDuration.textContent = `${data.durationMs} ms`;
  const ratio = data.inputBytes > 0
    ? (((data.outputBytes - data.inputBytes) / data.inputBytes) * 100).toFixed(1)
    : '0.0';
  const sign = Number(ratio) > 0 ? '+' : '';
  els.statSize.textContent = `${data.inputBytes}B → ${data.outputBytes}B (${sign}${ratio}%)`;
  els.statPasses.textContent = `${data.stats.passes} 轮`;

  const fields = [
    ['normalizedLiterals', '字面量'],
    ['inlinedConstants', '常量内联'],
    ['foldedExpressions', '表达式折叠'],
    ['decodedCalls', '解码求值'],
    ['restoredProxies', '花指令还原'],
    ['normalizedMembers', '属性点号'],
    ['prunedBranches', '死分支裁剪'],
    ['flattenedSwitches', '控制流展平'],
  ];

  let total = 0;
  els.statBreakdown.innerHTML = '';
  for (const [key, label] of fields) {
    const val = data.stats[key] || 0;
    total += val;
    if (val > 0) {
      const pill = document.createElement('span');
      pill.className = 'stat-pill';
      pill.textContent = `${label}: ${val}`;
      els.statBreakdown.append(pill);
    }
  }
  if (total === 0) {
    els.statBreakdown.textContent = '无变更（源码已足够干净或命中安全保守边界）';
  }
  els.statTotalOps.textContent = String(total);
}

/**
 * 浏览器端隔离 Web Worker 对拍（带硬超时强制终止，防止死循环卡死页面）。
 */
function verifyInBrowserWorker({ obfuscated, deobfuscated, entryName, inputs, timeoutMs = 2000 }) {
  return new Promise((resolve) => {
    try {
      window.SafeAstEngine.parseCode(deobfuscated);
    } catch (parseErr) {
      resolve({ ok: false, verified: false, error: `反混淆产物无法重新解析: ${parseErr.message}` });
      return;
    }

    const worker = new Worker('/verify-worker.js');
    const timer = setTimeout(() => {
      worker.terminate();
      resolve({ ok: false, verified: false, error: `沙箱执行超过 ${timeoutMs}ms 已强制中止` });
    }, timeoutMs);

    worker.onmessage = (ev) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(ev.data);
    };
    worker.onerror = (err) => {
      clearTimeout(timer);
      worker.terminate();
      resolve({ ok: false, verified: false, error: err.message || 'Worker 执行异常' });
    };
    worker.postMessage({ obfuscated, deobfuscated, entryName, inputs });
  });
}

async function runDeobfuscate() {
  const code = els.inputCode.value;
  if (!code.trim()) {
    showToast('请先输入或加载待反混淆的 JavaScript 源码', true);
    return;
  }
  const passes = state.allPasses.filter((p) => state.selectedPasses.has(p));
  if (passes.length === 0) {
    showToast('请至少勾选一个 Pass', true);
    return;
  }

  els.btnRun.disabled = true;
  els.btnRun.textContent = '运行中...';
  try {
    let data;
    if (state.runtimeMode === 'browser-static') {
      data = window.SafeAstEngine.deobfuscateCode(code, {
        passes,
        safe: state.safeMode,
      });
    } else {
      const resp = await fetch('/api/deobfuscate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, passes, safe: state.safeMode }),
      });
      data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || '反混淆执行失败');
      }
    }
    els.outputCode.value = data.code;
    renderStats(data);

    const detected = detectTopLevelEntryName(code);
    if (!els.verifyEntry.value.trim() && detected) {
      els.verifyEntry.value = detected;
    }
    const currentEntry = els.verifyEntry.value.trim() || detected || '待指定入口';
    renderVerifyIdle({
      icon: '⚡',
      title: `反混淆已就绪（耗时 ${data.durationMs}ms，${data.stats.passes} 轮收敛）`,
      detail: `点击右上角「⚡ 运行前后语义对拍」，在隔离沙箱中验证入口函数 ${currentEntry} 的前后输出是否 100% 一致。`,
    });
    showToast(`反混淆完成：${data.durationMs}ms，${data.stats.passes} 轮收敛`);
  } catch (err) {
    showToast(err.message, true);
  } finally {
    els.btnRun.disabled = false;
    els.btnRun.textContent = '▶ 执行安全反混淆';
  }
}

async function runVerify() {
  const obfuscated = els.inputCode.value;
  const deobfuscated = els.outputCode.value;
  let entryName = els.verifyEntry.value.trim();

  if (!obfuscated.trim() || !deobfuscated.trim()) {
    showToast('请先执行反混淆生成输出结果，再进行语义对拍', true);
    return;
  }
  if (!entryName) {
    const auto = detectTopLevelEntryName(obfuscated);
    if (auto) {
      entryName = auto;
      els.verifyEntry.value = auto;
    } else {
      showToast('请填写待对拍的入口函数名（--entry）', true);
      return;
    }
  }

  let inputs;
  try {
    inputs = JSON.parse(els.verifyInputs.value.trim() || '[[]]');
    if (!Array.isArray(inputs) || inputs.length === 0 || !inputs.every((row) => Array.isArray(row))) {
      throw new Error('JSON 必须是非空的二维数组，例如 [["hello"]]');
    }
  } catch (err) {
    showToast(`调用参数 JSON 格式有误: ${err.message}`, true);
    return;
  }

  els.btnVerify.disabled = true;
  els.btnVerify.textContent = '对拍中...';
  renderVerifyIdle({
    icon: '⏳',
    title: '正在隔离沙箱中双跑对比...',
    detail: `入口函数 ${entryName} · 共 ${inputs.length} 组输入用例`,
  });

  try {
    let data;
    if (state.runtimeMode === 'browser-static') {
      data = await verifyInBrowserWorker({ obfuscated, deobfuscated, entryName, inputs });
    } else {
      const resp = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ obfuscated, deobfuscated, entryName, inputs }),
      });
      data = await resp.json();
    }

    renderVerifyReport(data, entryName);
    if (data.verified) {
      showToast('语义等价对拍 100% 通过');
    } else {
      showToast('语义对拍未通过，请查看对比详情', true);
    }
  } catch (err) {
    renderVerifyReport({ ok: false, verified: false, error: err.message }, entryName);
    showToast(err.message, true);
  } finally {
    els.btnVerify.disabled = false;
    els.btnVerify.textContent = '⚡ 运行前后语义对拍';
  }
}

async function saveToLocalOutput() {
  const code = els.outputCode.value;
  const filename = els.saveFilename.value.trim() || 'deobfuscated.js';
  if (!code.trim()) {
    showToast('当前尚无反混淆输出可写入', true);
    return;
  }

  // 云端纯静态模式：优先使用现代浏览器 File System Access API 写入本地文件，不支持则自动降级为下载
  if (state.runtimeMode === 'browser-static') {
    const cleanName = (filename.replace(/[\\/]/g, '_').endsWith('.js') ? filename : `${filename}.js`);
    if (typeof window.showSaveFilePicker === 'function') {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: cleanName,
          types: [{ description: 'JavaScript 文件', accept: { 'application/javascript': ['.js'] } }],
        });
        const writable = await handle.createWritable();
        await writable.write(code);
        await writable.close();
        showToast(`已直接写入本地文件: ${handle.name}`);
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
    downloadOutput();
    return;
  }

  try {
    const resp = await fetch('/api/save', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename, code }),
    });
    const data = await resp.json();
    if (!resp.ok || !data.ok) {
      throw new Error(data.error || '写入失败');
    }
    showToast(`已写入 ./output/${data.filename} (${data.bytes} B)`);
  } catch (err) {
    showToast(err.message, true);
  }
}

function downloadOutput() {
  const code = els.outputCode.value;
  if (!code.trim()) {
    showToast('当前尚无输出结果可下载', true);
    return;
  }
  const filename = (els.saveFilename.value.trim() || 'deobfuscated.js').replace(/[\\/]/g, '_');
  const blob = new Blob([code], { type: 'application/javascript;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.js') ? filename : `${filename}.js`;
  a.click();
  URL.revokeObjectURL(url);
  showToast(`已触发浏览器下载: ${a.download}`);
}

function handleCustomSourceLoaded(code, suggestedFileName) {
  state.currentFixtureFile = '';
  els.fixtureSelect.value = '';
  const detected = detectTopLevelEntryName(code);
  if (detected) {
    els.verifyEntry.value = detected;
    if (!suggestedFileName) {
      els.saveFilename.value = `${detected}.deob.js`;
    }
  }
  if (suggestedFileName) {
    els.saveFilename.value = suggestedFileName.replace(/\.js$/i, '.deob.js');
  }
  renderVerifyIdle({
    icon: '📝',
    title: '已载入自定义混淆代码',
    detail: detected
      ? `已自动识别顶层入口函数 ${detected}；点击「▶ 执行安全反混淆」后即可补充参数进行语义对拍。`
      : '点击「▶ 执行安全反混淆」完成还原，再填入入口函数名与 JSON 参数执行语义对拍。',
  });
}

async function loadFixture(file) {
  if (!file) return;
  try {
    let fixture;
    let code;
    if (state.runtimeMode === 'browser-static') {
      fixture = state.fixtures.find((item) => item.file === file);
      code = state.fixtureCodeMap.get(file);
      if (!fixture || typeof code !== 'string') throw new Error('未找到内置靶场');
    } else {
      const resp = await fetch(`/api/fixtures/${encodeURIComponent(file)}`);
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || '加载靶场失败');
      fixture = data.fixture;
      code = data.code;
    }

    state.currentFixtureFile = file;
    els.inputCode.value = code;
    els.verifyEntry.value = fixture.entryName;
    els.verifyInputs.value = JSON.stringify(fixture.inputs);
    els.saveFilename.value = file.replace(/\.js$/i, '.deob.js');
    updateCaseBadge();
    await runDeobfuscate();
  } catch (err) {
    showToast(err.message, true);
  }
}

async function detectRuntimeAndLoadMeta() {
  // 若页面已加载 browser-entry 打包引擎，且无本地 /api/meta，自动切换至 Cloudflare 浏览器离线沙箱模式
  if (window.SafeAstEngine) {
    const resp = await fetch('/fixtures.json');
    if (!resp.ok) throw new Error('加载静态靶场数据失败');
    const meta = await resp.json();
    state.runtimeMode = 'browser-static';
    for (const fx of meta.fixtures) {
      state.fixtureCodeMap.set(fx.file, fx.code);
    }
    if (els.modeBadge) {
      els.modeBadge.textContent = 'Cloudflare 浏览器离线沙箱模式';
    }
    if (els.verifyEnginePill) {
      els.verifyEnginePill.textContent = 'Web Worker 隔离沙箱 · 2000ms 熔断';
    }
    if (els.saveLabel) {
      els.saveLabel.innerHTML = '保存至本机文件：';
    }
    return meta;
  }

  const resp = await fetch('/api/meta');
  if (!resp.ok) throw new Error('无法连接本地工作台后端');
  state.runtimeMode = 'local-api';
  if (els.verifyEnginePill) {
    els.verifyEnginePill.textContent = 'node:vm 隔离沙箱 · 1500ms 熔断';
  }
  return resp.json();
}

async function init() {
  const meta = await detectRuntimeAndLoadMeta();
  state.allPasses = meta.allPasses;
  state.safePasses = meta.safePasses;
  state.fixtures = meta.fixtures;
  els.versionBadge.textContent = `v${meta.version}`;

  for (const fx of meta.fixtures) {
    const opt = document.createElement('option');
    opt.value = fx.file;
    opt.textContent = fx.label;
    els.fixtureSelect.append(opt);
  }

  setSelectedPasses(meta.allPasses);

  els.fixtureSelect.addEventListener('change', () => loadFixture(els.fixtureSelect.value));
  els.btnModeFull.addEventListener('click', () => setSelectedPasses(state.allPasses));
  els.btnModeSafe.addEventListener('click', () => setSelectedPasses(state.safePasses));
  els.btnRun.addEventListener('click', runDeobfuscate);
  els.btnVerify.addEventListener('click', runVerify);
  els.btnSaveLocal.addEventListener('click', saveToLocalOutput);
  els.btnDownload.addEventListener('click', downloadOutput);
  els.verifyInputs.addEventListener('input', updateCaseBadge);

  els.btnDetectEntry.addEventListener('click', () => {
    const detected = detectTopLevelEntryName(els.inputCode.value);
    if (!detected) {
      showToast('未在左侧源码中识别到顶层入口函数，请手动填写', true);
      return;
    }
    els.verifyEntry.value = detected;
    showToast(`已自动识别入口函数: ${detected}`);
  });

  els.btnFormatInputs.addEventListener('click', () => {
    try {
      const parsed = JSON.parse(els.verifyInputs.value.trim() || '[[]]');
      if (!Array.isArray(parsed) || parsed.length === 0 || !parsed.every((row) => Array.isArray(row))) {
        throw new Error('需为非空二维数组，例如 [["hello"]]');
      }
      els.verifyInputs.value = JSON.stringify(parsed);
      updateCaseBadge();
      showToast(`JSON 校验通过：共 ${parsed.length} 组用例`);
    } catch (err) {
      updateCaseBadge();
      showToast(`JSON 格式有误: ${err.message}`, true);
    }
  });

  // 用户手动粘贴新代码时，自动识别入口函数并重置过时的靶场状态
  els.inputCode.addEventListener('paste', () => {
    setTimeout(() => {
      const code = els.inputCode.value;
      if (code.trim()) {
        handleCustomSourceLoaded(code);
      }
    }, 0);
  });

  els.btnClearInput.addEventListener('click', () => {
    state.currentFixtureFile = '';
    els.fixtureSelect.value = '';
    els.inputCode.value = '';
    els.outputCode.value = '';
    els.verifyEntry.value = '';
    renderVerifyIdle({
      icon: '🛡️',
      title: '等待输入混淆源码',
      detail: '粘贴或导入 .js 文件并执行反混淆后，可在此运行语义等价对拍。',
    });
  });

  els.btnCopy.addEventListener('click', async () => {
    if (!els.outputCode.value) {
      showToast('尚无输出代码可复制', true);
      return;
    }
    await navigator.clipboard.writeText(els.outputCode.value);
    showToast('已复制反混淆代码到剪贴板');
  });

  els.fileInput.addEventListener('change', async () => {
    const file = els.fileInput.files?.[0];
    if (!file) return;
    const text = await file.text();
    els.inputCode.value = text;
    handleCustomSourceLoaded(text, file.name);
    showToast(`已载入本地文件: ${file.name}`);
  });

  const inputPanel = els.inputCode.closest('.editor-panel');
  inputPanel.addEventListener('dragover', (e) => {
    e.preventDefault();
    inputPanel.classList.add('drag-over');
  });
  inputPanel.addEventListener('dragleave', () => inputPanel.classList.remove('drag-over'));
  inputPanel.addEventListener('drop', async (e) => {
    e.preventDefault();
    inputPanel.classList.remove('drag-over');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const text = await file.text();
    els.inputCode.value = text;
    handleCustomSourceLoaded(text, file.name);
    showToast(`已拖入文件: ${file.name}`);
  });

  els.fixtureSelect.value = '06_combo_pipeline.js';
  await loadFixture('06_combo_pipeline.js');
}

init().catch((err) => showToast(`初始化失败: ${err.message}`, true));
