<div align="center">

<a href="https://ast-parse.pages.dev/" target="_blank">
  <img src="docs/assets/cover.png" alt="safe-ast-deobfuscator 封面" width="100%" />
</a>

<br />
<br />

[![Live Demo](https://img.shields.io/badge/Live%20Demo-ast--parse.pages.dev-2ea043?style=for-the-badge&logo=cloudflarepages&logoColor=white)](https://ast-parse.pages.dev/)
[![CI](https://img.shields.io/github/actions/workflow/status/judgedee777-del/safe-ast-deobfuscator/ci.yml?branch=main&style=for-the-badge&logo=githubactions&logoColor=white&label=CI)](https://github.com/judgedee777-del/safe-ast-deobfuscator/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18.0-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Tests](https://img.shields.io/badge/Tests-43%2F43%20Passing-2f81f7?style=for-the-badge&logo=checkmarx&logoColor=white)](#5-层自动化测试金字塔)
[![Eval-Free](https://img.shields.io/badge/Security-Zero%20eval()-a371f7?style=for-the-badge&logo=shield&logoColor=white)](#为什么选择-soundness-first)
[![Release](https://img.shields.io/badge/Release-v1.0.0-0969da?style=for-the-badge&logo=git&logoColor=white)](https://github.com/judgedee777-del/safe-ast-deobfuscator/releases)
[![License](https://img.shields.io/badge/License-MIT-8b949e?style=for-the-badge)](LICENSE)

<p align="center">
  <strong>Soundness-First（语义安全优先）的模块化 Babel AST 反混淆与沙箱对拍工具箱</strong><br />
  拒绝危险的 <code>eval()</code> · 拒绝静默改坏状态机 · 内置无副作用 AST 解释器与双端隔离沙箱语义等价校验
</p>

<p align="center">
  <a href="https://ast-parse.pages.dev/">🚀 在线体验</a> ·
  <a href="#界面预览与图文演示">🖥️ 界面预览</a> ·
  <a href="#核心模块详解">🧩 模块详解</a> ·
  <a href="#使用指南4-种方式快速上手">⚡ 怎么用</a> ·
  <a href="#实战案例before--after">🧪 实战例子</a> ·
  <a href="#语义安全边界拦截-5-类真实-js-陷阱">🛡️ 安全边界</a> ·
  <a href="#实测-benchmark">📊 Benchmark</a>
</p>

</div>

---

## 为什么选择 Soundness-First？

开源社区中许多 AST 反混淆脚本采用“一把梭”思路——直接 `eval` 执行提取出的解密函数、按变量名全局替换花指令、无视语句顺序盲目内联常量或裁剪分支。在真实复杂混淆脚本或状态机中，这类激进改动常常**静默破坏运行时语义**：代码表面上变短了，跑出来的签名/结果却错了，甚至直接报 `SyntaxError` / `ReferenceError`。

`safe-ast-deobfuscator` 将编译原理中的 **保守正确性（Soundness）** 作为最高准则：

| 维度 | 传统反混淆脚本常见痛点 | `safe-ast-deobfuscator` 工程方案 |
| :--- | :--- | :--- |
| **静态解密求值** | 直接 `eval()` / `vm` 执行未校验代码，存在宿主污染与 RCE 风险 | 自研零 `eval` 无副作用 AST 解释器（[src/safe-eval.js](src/safe-eval.js)），词法作用域隔离 + 迭代上限防死循环 |
| **常量与数组内联** | 无视条件分支、`var` 声明提升与数组别名逃逸，静默改坏初值 | 强制检查无条件作用域、支配顺序、写上下文与无逃逸；**拿不准宁可保守跳过** |
| **空壳与花指令清理** | 顶层堆满已解码的空壳函数，或跨作用域同名花指令互相覆盖 | 按 Babel `Binding` 对象精准隔离；0 引用局部纯解码器与已内联代理属性自动安全裁剪 |
| **可信度验证** | 改完只能凭肉眼猜“大概没坏” | 内置 **语义等价对拍校验**（`Web Worker` / `node:vm`），同批输入双跑逐项比对，100% 等价才算过关 |

---

## 界面预览与图文演示

无需安装任何本地环境，打开托管在 Cloudflare Pages 的 **100% 浏览器端离线反混淆工作台** 即可体验：

> 🌐 **在线体验地址**：**[https://ast-parse.pages.dev/](https://ast-parse.pages.dev/)**  
> *所有 Babel AST 解析、9 路 Pass 变换与 `Web Worker` 语义对拍均在你本机浏览器内完成，**零代码上传任何服务器**。*

### 1. 综合混淆一键净化（体积缩减 `-58.3%`，自动清除空壳解码器）

默认载入综合靶场 `06_combo_pipeline.js`（叠加 Unicode/十六进制、IIFE 常量数组、Hex 解码器、OB 对象花指令、`while-switch` 控制流平坦化与静态死分支）。仅 **2 轮不动点收敛** 即还原为清晰直线代码，顶部 0 引用空壳解码器自动清理，右侧第一眼直接看到干净的核心算法：

<div align="center">
  <a href="https://ast-parse.pages.dev/" target="_blank">
    <img src="docs/assets/workbench-overview.png" alt="safe-ast-deobfuscator 在线工作台全景演示" width="96%" />
  </a>
</div>

<br />

### 2. 全新「语义等价对拍校验中心」（逐用例前后对比表）

> **什么是“语义等价对拍校验”？**  
> 把**混淆前的代码**与**反混淆后的代码**，拿同一批输入参数送进隔离沙箱各跑一遍，逐项比对两端返回值（精确区分 `undefined` / `NaN` / `-0` / 对象结构）。全部一致才证明反混淆只变清晰了、没有改坏原逻辑。

支持 **「✨ 自动识别入口」**（基于 Babel AST 扫描顶层入口函数）、实时 JSON 用例数校验，并以结构化表格清晰展示每组用例的 `输入参数`、`混淆前输出`、`反混淆后输出` 与 `✓ 一致 / ✕ 偏离` 结论：

<div align="center">
  <img src="docs/assets/verify-sandbox.png" alt="语义等价对拍校验中心逐用例对比特写" width="94%" />
</div>

<br />

### 3. 语义陷阱保守防御演示（“该动的动，危险边界绝不硬改”）

切换到内置陷阱靶场 `05_scope_and_mutation_traps.js`（刻意混入条件 `var` 提升、`for-switch` 中间条件 `continue`、数组原地 `reverse()`、局部遮蔽 `NaN/Infinity`、死分支 `var` 提升）。工具精准避开全部危险边界、安全完成 8 处合法归一化，沙箱对拍 **2 / 2 用例 100% 等价通过**：

<div align="center">
  <img src="docs/assets/safety-traps-demo.png" alt="B1-B4 语义陷阱保护与对拍通过演示" width="96%" />
</div>

---

## 核心模块详解

项目按 **“纯引擎内核 → 可插拔 Pass → 沙箱对拍器 → 多端交互外壳”** 严格分层解耦，确保核心引擎 `src/core.js` **零 Node 内置依赖**，一套代码同时运行于 Node.js CLI、本地 HTTP 工作台与浏览器离线静态站点。

```mermaid
flowchart LR
    A["混淆源码 Input JS"] --> B["@babel/parser\nAST 解析"]
    B --> C["src/core.js\n多轮不动点调度器"]
    subgraph C["9 个可插拔独立 Pass（src/passes/）"]
        direction TB
        P1["1. literals · 转义/进制归一化"]
        P2["2. literal-arrays · 逃逸分析数组内联"]
        P3["3. const-bindings · 支配顺序常量传播"]
        P4["4. const-fold · 纯表达式静态折叠"]
        P5["5. pure-decoders · 零 eval 解码与空壳清理"]
        P6["6. object-proxies · Binding 隔离花指令还原"]
        P7["7. member-normalize · 合法属性点号归一化"]
        P8["8. dead-branches · 保提升死分支裁剪"]
        P9["9. control-flow · for/while-switch 安全展平"]
    end
    C --> D["@babel/generator\n可读代码生成"]
    D --> E{"语义等价对拍校验\nnode:vm / Web Worker"}
    E -- "100% 等价" --> F["输出清晰源码 + 统计报告"]
    E -- "语义偏离" --> G["红标拦截（拒绝写出错误文件）"]
```

### 一、五大功能模块总览

| 模块 | 核心文件 | 职责与设计亮点 |
| :--- | :--- | :--- |
| **1. 核心调度引擎** | [src/core.js](src/core.js)<br>[src/index.js](src/index.js) | 管理 9 路 Pass 注册表、`--safe` / `--passes` 编排与最多 `12` 轮不动点迭代收敛；`core.js` 零 `node:fs` / `node:vm` 依赖，可直接打包到浏览器运行 |
| **2. 零 `eval` AST 解释器** | [src/safe-eval.js](src/safe-eval.js) | 纯静态 AST 解释执行引擎：支持词法块级/函数作用域（`SafeEnvironment`）、白名单字符串/数组纯方法、原地 `reverse()` 语义、循环 `10,000` 次上限熔断与特殊数值（`NaN`/`Infinity`/`-0`）过滤 |
| **3. 9 路可插拔 Pass** | [src/passes/](src/passes/) | 每个 Pass 独立文件、独立统计计数、可任意勾选组合；严格遵循逃逸分析、写上下文拦截、支配顺序与声明提升保护 |
| **4. 双端语义对拍沙箱** | [src/verify/semantic-check.js](src/verify/semantic-check.js)<br>[web/verify-worker.js](web/verify-worker.js) | Node 端基于 `node:vm`、浏览器端基于隔离 `Web Worker`；均带硬超时熔断与深度严格比对（`Object.is` 语义），返回逐用例前后输出详情 `caseResults` |
| **5. CLI / Web 工作台 / 打包器** | [bin/safe-deob.js](bin/safe-deob.js)<br>[src/web/server.js](src/web/server.js)<br>[web/](web/)<br>[scripts/build-web.js](scripts/build-web.js) | 提供命令行工具、零依赖 `node:http` 本地服务（仅绑 `127.0.0.1` + 路径穿越拦截）、双模式自适应 Web 前端与 `esbuild` 一键静态打包器 |

### 二、9 个内置 Pass 详细清单

| 序号 | Pass 名称 | 保守模式 (`--safe`) | 对应文件 | 核心能力 |
| :---: | :--- | :---: | :--- | :--- |
| 1 | `literals` | ✅ | [literals.js](src/passes/literals.js) | 将 `\uXXXX` / `\xXX` 转义字符串及 `0x` / `0b` / `0o` 进制数字归一化为可读明文 |
| 2 | `literal-arrays` | ✅ | [literal-arrays.js](src/passes/literal-arrays.js) | 对通过“只读 + 无写上下文 + 无别名逃逸”校验的 IIFE 常量数组参数做静态下标内联 |
| 3 | `const-bindings` | ✅ | [const-bindings.js](src/passes/const-bindings.js) | 仅在无条件同作用域且严格支配顺序下传播只读字符串常量，杜绝提前内联提升 `var` |
| 4 | `const-fold` | ✅ | [const-fold.js](src/passes/const-fold.js) | 折叠无变量依赖的二元/一元/逻辑/三目/模板表达式及白名单静态调用（如 `["a","b"].join("")`） |
| 5 | `pure-decoders` | ✅ | [pure-decoders.js](src/passes/pure-decoders.js) | 调用 `safe-eval.js` 求值局部纯函数解码器（反转 / XOR / Hex），0 引用后安全清理局部空壳定义（保留顶层与 `eval` 作用域） |
| 6 | `object-proxies` | ⬜ | [object-proxies.js](src/passes/object-proxies.js) | 按 Babel `Binding` 隔离还原 OB 风格字符串、运算符、调用转发花指令，并按需裁剪已内联的单个代理属性 |
| 7 | `member-normalize` | ✅ | [member-normalize.js](src/passes/member-normalize.js) | 将合法静态标识符形式的 `obj["prop"]` 与 `{"key": v}` 归一化为点号访问与裸键 |
| 8 | `dead-branches` | ⬜ | [dead-branches.js](src/passes/dead-branches.js) | 裁剪静态真假 `if` 死分支；若被弃分支内含外层可见的 `var` / `FunctionDeclaration` 提升则保守跳过 |
| 9 | `control-flow` | ⬜ | [control-flow.js](src/passes/control-flow.js) | 安全展平 `for-switch` 与 OB `while-switch (split)` 平坦化状态机，递归审计非尾部 `continue`/`break` 跳转防语法损坏 |

---

## 使用指南（4 种方式快速上手）

### 方式 1：浏览器在线工作台（零安装，最推荐）

直接打开 **[https://ast-parse.pages.dev/](https://ast-parse.pages.dev/)**（无需登录、不上传源码）：

1. **导入待分析代码**：从左上角下拉框选择 6 个内置脱敏靶场，或直接粘贴 / 拖拽本地 `.js` 文件进入左侧编辑区；
2. **选择反混淆策略**：一键切换 **「全量模式 (9 Pass)」** 或 **「保守模式 (`--safe`)」**，也可逐个勾选下方 9 个 Pass 胶囊自由编排；
3. **执行并查看统计**：点击 **「▶ 执行安全反混淆」**，实时查看耗时、字节压缩率、不动点轮次与每个 Pass 的精确命中数；
4. **语义等价对拍验证**：
   - 点击底部 **「✨ 自动识别入口」**（粘贴新代码时也会自动识别顶层函数名）；
   - 在 **测试用例参数** 中填入二维 JSON 数组（例如 `[["hello"], ["world"]]`），右上角绿标实时提示用例数；
   - 点击 **「⚡ 运行前后语义对拍」**，即刻生成逐用例前后对比表，确认 100% 一致；
5. **保存还原产物**：点击 **「复制代码」**、**「浏览器下载 .js」** 或 **「写入到本地文件」**（调用浏览器 `File System Access API` 直写磁盘）。

<details>
<summary>🎮 30 秒进阶试玩：复制这段 8 重混淆签名样本粘贴到在线工作台（含自动识别与 3 组对拍）</summary>

将下方代码直接粘贴到 [https://ast-parse.pages.dev/](https://ast-parse.pages.dev/) 左侧编辑区（叠加了 IIFE 常量表、链式 XOR + Hex 双解码器、OB 多层花指令、死分支与 8 路 `while-switch` 平坦化），系统会自动识别入口 `buildRequestSign` 并一键还原、清空空壳解码器，同时主动保守保留重复使用参数的 `_0xOps.x0d`：

```javascript
var buildRequestSign = (function (_0xTbl, _0xNums) {
  function _0xXor(s) {
    if (!s) return "";
    for (var o = "", p = 0x1000, i = 0; i < s.length; i++) {
      var c = s.charCodeAt(i);
      o += String.fromCharCode(c ^ p);
      p = c;
    }
    return o;
  }
  function _0xHex(s) {
    if (!s) return "";
    var arr = [], segs = s.split(",");
    for (var i = 0; i < segs.length; i++) {
      arr.push(String.fromCharCode(parseInt(segs[i], 16)));
    }
    return arr.join("");
  }
  var _0xOps = {
    'x0a': function (a, b) { return a ^ b; },
    'x0b': function (a, b) { return (a + b) >>> 0; },
    'x0c': function (a, b) { return (a * b) >>> 0; },
    'x0d': function (a, b) { return (a << b) | (a >>> (32 - b)); },
    'x0e': function (a, b) { return a + b; },
    'x0f': function (fn, x) { return fn(x); },
    'x10': '\u0076\u0033\x5f',
    'x11': '\x2d',
    'x12': '\u0030',
  };
  return function (uid, apiPath, ts) {
    var _0xFlow = "4|1|6|0|7|2|5|3".split("|"), _0xPc = 0;
    var norm, payload, h1, h2, rounds, i, ch, sigA, sigB, tag, finalOut;
    while (true) {
      switch (_0xFlow[_0xPc++]) {
        case "0":
          if ((0x2a ^ 0x2a) !== 0) { h1 = 0xdeadbeef; h2 = 0xcafebabe; }
          else {
            for (i = 0x0; i < payload[_0xHex("6c,65,6e,67,74,68")]; i++) {
              ch = payload[_0xXor("\u1063\u100b\u106a\u1018\u105b\u1034\u1050\u1035\u1074\u1000")](i);
              h1 = _0xOps['x0c'](_0xOps['x0a'](h1, ch), _0xNums[0]);
              h2 = _0xOps['x0b'](_0xOps['x0d'](h2, (0x1 << 0x2) + 0x1), _0xOps['x0a'](ch, i * (0x7 + 0x6)));
            }
          }
          continue;
        case "1":
          if (0x10 - 0xa === 0x6) {
            payload = _0xOps['x0e'](
              _0xOps['x0e'](_0xHex("41,53,54,2d,53,49,47,2d,56,33,23"), norm),
              _0xOps['x0e'](_0xTbl[1], _0xOps['x0f'](String, ts))
            );
          } else { payload = "FAKE_DEAD_BRANCH"; }
          continue;
        case "2":
          sigA = (h1 >>> 0x0)[_0xHex("74,6f,53,74,72,69,6e,67")](0x10)[_0xXor("\u1070\u1011\u1075\u1026\u1052\u1033\u1041\u1035")](0x8, _0xOps['x12']);
          sigB = (h2 >>> 0x0)[_0xHex("74,6f,53,74,72,69,6e,67")](0x24)[_0xXor("\u1074\u101b\u104e\u103e\u104e\u102b\u1059\u101a\u107b\u1008\u106d")]()[_0xXor("\u1070\u1011\u1075\u1026\u1052\u1033\u1041\u1035")](0x7, _0xOps['x12']);
          continue;
        case "3": return finalOut;
        case "4":
          norm = _0xOps['x0e'](
            _0xOps['x0e'](_0xOps['x0f'](String, uid)[_0xTbl[0]](), _0xTbl[2]),
            _0xOps['x0f'](String, apiPath)[_0xTbl[0]]()
          );
          continue;
        case "5":
          tag = _0xOps['x0a'](h1, h2);
          tag = (tag >>> 0x0)[_0xHex("74,6f,53,74,72,69,6e,67")](0x10)[_0xXor("\u1073\u101f\u1076\u1015\u1070")](0x0, 0x4)[_0xXor("\u1074\u101b\u104e\u103e\u104e\u102b\u1059\u101a\u107b\u1008\u106d")]();
          finalOut = _0xOps['x0e'](
            _0xOps['x0e'](_0xOps['x10'], sigA),
            _0xOps['x0e'](_0xOps['x11'], _0xOps['x0e'](sigB, _0xOps['x0e'](_0xOps['x11'], tag)))
          );
          continue;
        case "6":
          h1 = _0xNums[1]; h2 = _0xNums[2]; rounds = (0b11 << 0x1) - 0o2;
          continue;
        case "7":
          for (i = 0x0; i < rounds; i++) {
            h1 = _0xOps['x0a'](h1, h1 >>> (0x10 - 0x3));
            h1 = _0xOps['x0c'](h1, _0xNums[3]);
            h2 = _0xOps['x0a'](h2, h1 >>> (0x7 + 0x4));
          }
          continue;
      }
      break;
    }
  };
})(["trim", "|", "@"], [0x01000193, 0x811c9dc5, 0x9e3779b9, 0x85ebca6b]);
```

- **入口函数名**：`buildRequestSign`
- **测试用例参数 JSON**：`[["  user_001 ", " /api/v3/order ", 1735123456], ["guest", "/login", 0], ["admin_99", "/v2/token/refresh", 1766654321]]`

</details>

---

### 方式 2：本地 Web 工作台（`node:vm` 沙箱 + 安全直写 `./output/`）

```bash
git clone https://github.com/judgedee777-del/safe-ast-deobfuscator.git
cd safe-ast-deobfuscator
npm install
npm run web
```

浏览器访问 `http://127.0.0.1:8787`（纯 `node:http` 零额外后端框架依赖，仅监听本机回环）：
- 自动切换为 **`127.0.0.1 本地安全模式`**，对拍在后端 Node.js 隔离 `node:vm` 沙箱执行；
- 点击 **「写入到本地文件」** 会安全落盘至受控 `./output/` 目录（内置 `../` 路径穿越拦截，绝不覆盖源文件）。

---

### 方式 3：CLI 命令行工具（批处理与自动化脚本）

```bash
# 1. 全量安全反混淆（默认全部 9 个 Pass）并打印终端统计
node bin/safe-deob.js test/fixtures/06_combo_pipeline.js -o output/combo.deob.js --stats

# 2. 保守模式（仅字面量/常量/纯解码/属性归一化，不重构控制流）
node bin/safe-deob.js input.js -o output/safe.js --safe

# 3. 精准组合指定 Pass 并输出机器可读 JSON 报告
node bin/safe-deob.js input.js -o output/custom.js \
  --passes literals,object-proxies,member-normalize --json

# 4. 反混淆 + node:vm 沙箱语义等价对拍（不等价直接非零退出且不写出错误文件）
node bin/safe-deob.js test/fixtures/06_combo_pipeline.js -o output/verified.js \
  --verify --entry encodePacket --inputs '[["auth",{"ok":true,"id":1}],["sync",[1,2,3]]]' --stats
```

<details>
<summary>📌 展开查看 CLI 全部参数说明与 JSON 输出示例</summary>

| 参数 | 说明 |
| :--- | :--- |
| `<input>` | 待反混淆的输入 JS 文件路径（禁止与 `-o` 相同，防误覆盖源文件） |
| `-o, --output <file>` | 反混淆后的输出文件路径 |
| `--safe` | 保守模式（仅启用 6 个无控制流变更的安全 Pass） |
| `--passes <p1,p2,...>` | 逗号分隔的自定义 Pass 列表 |
| `--max-passes <n>` | 不动点最大迭代轮次（默认 `12`） |
| `--stats` | 打印各 Pass 命中统计、体积变化与耗时 |
| `--json` | 输出结构化 JSON 报告（适合 CI 或脚本管道） |
| `--verify` | 写出前启用 `node:vm` 语义等价对拍 |
| `--entry <fn>` | 配合 `--verify` 指定入口函数名 |
| `--inputs <json\|file>` | 配合 `--verify` 指定二维参数数组 JSON 字符串或 JSON 文件路径 |

```json
{
  "ok": true,
  "durationMs": 11.84,
  "inputBytes": 1615,
  "outputBytes": 674,
  "stats": {
    "normalizedLiterals": 7,
    "inlinedConstants": 2,
    "decodedCalls": 1,
    "restoredProxies": 4,
    "normalizedMembers": 8,
    "prunedBranches": 1,
    "flattenedSwitches": 1,
    "passes": 2
  },
  "verified": true
}
```

</details>

---

### 方式 4：Node.js 编程 SDK

```javascript
const {
  deobfuscateCode,
  assertSemanticEquivalence,
  evaluateSemanticEquivalence,
} = require('./src/index.js');

const obfuscated = `
  function calcToken(seed) {
    var _p = { add: function (a, b) { return a + b; }, tag: '\\x76\\x31' };
    return _p['tag'] + ':' + _p['add'](seed, 0x10 - 6);
  }
`;

// 1. 执行安全反混淆
const { code, stats, durationMs } = deobfuscateCode(obfuscated, {
  safe: false,
  maxPasses: 12,
});

// 2. 获取逐用例结构化对拍报告（或使用 assertSemanticEquivalence 直接断言）
const report = evaluateSemanticEquivalence({
  obfuscated,
  deobfuscated: code,
  entryName: 'calcToken',
  inputs: [[0], [42], [100]],
});

console.log(`耗时 ${durationMs}ms | 等价校验: ${report.verified} | 结果:\n${code}`);
```

---

## 实战案例：Before / After

以内置综合靶场 [test/fixtures/06_combo_pipeline.js](test/fixtures/06_combo_pipeline.js) 为例，一次性叠加 **6 种经典混淆手段**：

<table>
<tr>
<th width="50%">🔴 Before（混淆输入 · 1615 B）</th>
<th width="50%">🟢 After（2 轮收敛 · 674 B · -58.3%）</th>
</tr>
<tr>
<td>

```javascript
var encodePacket = (function (tbl) {
  function hexDec(s) { /* Hex 逗号解码器 */ }
  var _ops = {
    'mix': function (a, b) {
      return ((a * 0x1f) + b) & 0xffff;
    },
    'join2': function (a, b) { return a + b; },
    'ver': '\u0076\u0032',
  };
  return function (channel, payload) {
    var _flow = "2|0|3|1".split("|"), _p = 0;
    var serialized, check, out, i;
    while (true) {
      switch (_flow[_p++]) {
        case "0":
          check = 0x0;
          for (i = 0x0; i < serialized["length"]; i++) {
            check = _ops['mix'](
              check,
              serialized[hexDec("63,68,61,72,43,6f,64,65,41,74")](i)
            );
          }
          continue;
        case "1": return out;
        case "2":
          if (true) {
            serialized = JSON[tbl[0]]({
              "c": String(channel),
              "d": payload,
              "v": _ops['ver'],
            });
          } else { serialized = "{}"; }
          continue;
        case "3":
          out = _ops['join2'](
            _ops['join2'](
              check[tbl[1]](0x10)["padStart"](0x4, "0"),
              "|"
            ),
            serialized
          );
          continue;
      }
      break;
    }
  };
})(["stringify", "toString"]);
```

</td>
<td>

```javascript
var encodePacket = function (tbl) {
  return function (channel, payload) {
    var serialized, check, out, i;
    serialized = JSON.stringify({
      c: String(channel),
      d: payload,
      v: "v2"
    });
    check = 0;
    for (i = 0; i < serialized.length; i++) {
      check =
        check * 31 + serialized.charCodeAt(i) & 65535;
    }
    out =
      check.toString(16).padStart(4, "0") +
      "|" +
      serialized;
    return out;
  };
}(["stringify", "toString"]);
```

**沙箱对拍验证结果（前后 100% 一致）：**
```json
[
  "9399|{\"c\":\"auth\",\"d\":{\"ok\":true,\"id\":1},\"v\":\"v2\"}",
  "4aae|{\"c\":\"sync\",\"d\":[1,2,3],\"v\":\"v2\"}"
]
```

</td>
</tr>
</table>

---

## 语义安全边界：拦截 5 类真实 JS 陷阱

以下 5 类高危边界全部固化在 [test/unit/safety.test.js](test/unit/safety.test.js) 与 [test/fixtures/05_scope_and_mutation_traps.js](test/fixtures/05_scope_and_mutation_traps.js) 中持续回归：

| 陷阱类别 | 典型反例代码 | 常见脚本为什么会改错 | 本项目防御策略 |
| :--- | :--- | :--- | :--- |
| **1. Babel `evaluate()` 越权读取提升 `var`** | `var a = s; var s = "ready";`<br>`if (flag) { var m = "on"; }` | Babel 内置 `path.evaluate()` 无视语句顺序与条件分支直接读 `binding.init`，把 `undefined` 错折成常量 | `const-bindings` 强制检查无条件作用域与语句支配顺序；`const-fold` 拒绝将含 `ReferencedIdentifier` 的子树交给 `path.evaluate()` |
| **2. 控制流展平后的非尾部 `continue`/`break`** | `case 0: if (!flag) continue; f(); continue;` | 仅剥离末尾 `continue`，展平删掉外层 `for/while` 后直接抛出 `SyntaxError: Unsyntactic continue` | `control-flow` 递归追踪嵌套循环深度，发现指向外层平坦化循环的中间跳转立即放弃展平 |
| **3. 解释器原地变异与特殊数值精度** | `arr.reverse(); return arr.join("");`<br>`var NaN = 999; Number.isNaN(0 / 0)` | 浅拷贝 `reverse()` 会算反结果；把 `0/0` 折成 `NaN` 会命中局部遮蔽变量，`-0` 折成 `0` 破坏 `Object.is` | `safe-eval.js` 在私有数组上遵循原生原地变异语义；`isFoldablePrimitive` 严格过滤 `NaN`/`Infinity`/`-0` |
| **4. 死分支裁剪丢失 `var`/`function` 提升** | `if (false) { var tag = "x"; }`<br>`return typeof tag;` | 整块删除 `if (false)` 会移除 `var tag` 声明提升，导致运行期抛出 `ReferenceError` | `dead-branches` 扫描被弃分支，一旦包含外层可见的 `var` 或 `FunctionDeclaration` 即保守跳过 |
| **5. OB 花指令同名污染 & 解码器误删** | 两处作用域定义同名 `_0x1`；<br>顶层解码器或含 `eval` 作用域 | 用变量名作 Map Key 会跨作用域覆盖；无脑删函数会破坏顶层导出或动态 `eval` 引用 | 花指令按 Babel `Binding` 对象隔离；仅清理 0 引用局部纯解码器，严格保留 Program 顶层与动态作用域 |

---

## 实测 Benchmark

在 Node.js `v22.16.0` 下执行 `npm run bench`（6 份完全脱敏的算法靶场端到端反混淆 + `node:vm` 语义等价对拍）：

| 靶场样本 | 混淆类型 | 体积变化 (B) | Switch 节点 | 迭代轮次 | 命中操作 | 耗时 (ms) | 语义等价 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `01_string_array_xor.js` | 常量数组 + 链式 XOR | 962 → 659 | 0 → 0 | 3 | 16 | 39.50 | ✅ PASS (3) |
| `02_object_proxy_ob.js` | OB 对象花指令 + 进制/Unicode | 1284 → 735 | 0 → 0 | 2 | 34 | 20.96 | ✅ PASS (2) |
| `03_cf_flatten_array.js` | `for-switch` 数组派发平坦化 | 1351 → 873 | 1 → 0 | 2 | 16 | 18.05 | ✅ PASS (2) |
| `04_cf_flatten_while.js` | `while-switch (split)` + 死分支 | 874 → 422 | 1 → 0 | 2 | 9 | 6.65 | ✅ PASS (2) |
| `05_scope_and_mutation_traps.js` | B1~B4 语义陷阱混合样本 | 2227 → 2100 | **1 → 1** | 3 | 8 | 18.95 | ✅ PASS (2) |
| `06_combo_pipeline.js` | 全套混淆叠加协议编解码 | 1615 → 674 | 1 → 0 | 2 | 24 | 11.84 | ✅ PASS (2) |

---

## 5 层自动化测试金字塔

零第三方测试框架依赖，基于 Node.js 原生 `node:test` + `node:vm` 构建 **43 项全绿回归测试**（GitHub Actions 已配置 Node 18 / 20 / 22 自动运行）：

```bash
npm test       # 运行全部 5 层共 43 项自动化测试
npm run bench  # 运行 6 个脱敏靶场的 Benchmark 与语义等价对拍
```

- **L1 正向单元测试**（[test/unit/positive.test.js](test/unit/positive.test.js)，12 项）：覆盖全部 9 个 Pass 标准混淆化简及 0 引用解码器 / 混合花指令属性精准裁剪。
- **L2 安全边界负面测试**（[test/unit/safety.test.js](test/unit/safety.test.js)，14 项）：覆盖逃逸分析、写上下文、顶层 / `eval` 作用域保护及 B1~B4 全部陷阱。
- **L3 `node:vm` 语义等价回归**（[test/semantic.test.js](test/semantic.test.js)，6 项）：6 份脱敏靶场前后双跑严格比对。
- **L4 CLI 与鲁棒性集成**（[test/cli.test.js](test/cli.test.js)，6 项）：防误覆盖、语法错误非零退出、死循环超时拦截、`--safe`/`--passes`/`--stats`/`--verify`。
- **L5 Web 工作台与路径安全**（[test/web.test.js](test/web.test.js)，5 项）：前端托管、反混淆与结构化对拍 API、安全写出 `./output/` 与 `../` 路径穿越拦截。

---

## 自行部署到 Cloudflare Pages

前端工作台支持 **本地 Node API / 云端离线浏览器双模式自动适配**，零后端代码执行风险：

```bash
# 构建 100% 自托管离线静态包（产出 ./dist，不依赖任何外部 CDN）
npm run build:pages
```

将本仓库接入 **Cloudflare Pages** 时仅需填写两项：
- **Build command**：`npm run build:pages`
- **Build output directory**：`dist`

---

## 目录结构

```text
safe-ast-deobfuscator/
├── bin/safe-deob.js             # CLI 命令行入口
├── src/
│   ├── core.js                  # 浏览器 / Node 通用纯 AST 不动点调度引擎
│   ├── index.js                 # Node.js SDK 入口（文件 IO + vm 语义对拍导出）
│   ├── safe-eval.js             # 零 eval 无副作用 AST 安全解释器
│   ├── passes/                  # 9 个可插拔独立 AST Pass
│   ├── verify/semantic-check.js # node:vm 隔离沙箱语义等价回归与结构化报告
│   └── web/
│       ├── browser-entry.js     # 浏览器静态打包入口（导出 SafeAstEngine）
│       └── server.js            # 零依赖 node:http 本地工作台服务端
├── web/                         # 双模式交互前端（index.html / styles.css / app.js / verify-worker.js）
├── scripts/                     # 静态包构建器（build-web.js）与 Benchmark 脚本
├── test/                        # 5 层测试金字塔（43 项）+ 6 个脱敏混淆靶场
└── docs/assets/                 # 封面图 cover.png 与工作台高清实机演示截图
```

---

## 免责声明（Disclaimer）

本项目仅用于 **JavaScript 编译原理学习、静态程序分析研究、代码审计与合法授权范围内的安全评估**。仓库中所有测试与靶场样本均为独立编写的通用算法代码，不包含任何第三方商业产品源码。请严格遵守所在国家与地区的法律法规，切勿用于任何未经授权的逆向或破坏行为。

## License

[MIT](LICENSE)
