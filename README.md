<div align="center">

<a href="https://ast-5ji.pages.dev/" target="_blank">
  <img src="docs/assets/hero-banner.svg" alt="safe-ast-deobfuscator" width="100%" />
</a>

<br />
<br />

[![Live Demo](https://img.shields.io/badge/Live%20Demo-ast--5ji.pages.dev-2ea043?style=for-the-badge&logo=cloudflarepages&logoColor=white)](https://ast-5ji.pages.dev/)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18.0-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Tests](https://img.shields.io/badge/Tests-41%2F41%20Passing-2f81f7?style=for-the-badge&logo=checkmarx&logoColor=white)](#5-层自动化测试金字塔)
[![Eval-Free](https://img.shields.io/badge/Security-Zero%20eval()-a371f7?style=for-the-badge&logo=shield&logoColor=white)](#为什么选择-soundness-first)
[![License](https://img.shields.io/badge/License-MIT-8b949e?style=for-the-badge)](LICENSE)

<p align="center">
  <strong>Soundness-First（语义安全优先）的模块化 Babel AST 反混淆工具箱</strong><br />
  拒绝危险的 <code>eval</code> · 拒绝静默改坏状态机 · 内置无副作用 AST 解释器与双端沙箱语义等价对拍
</p>

<p align="center">
  <a href="https://ast-5ji.pages.dev/">🚀 在线免安装体验</a> ·
  <a href="#在线工作台与图文演示">🖥️ 界面预览</a> ·
  <a href="#快速上手4-种使用方式">⚡ 使用方法</a> ·
  <a href="#实战案例before--after">🧪 实战例子</a> ·
  <a href="#语义安全边界拦截-5-类真实-js-陷阱">🛡️ 安全边界</a> ·
  <a href="#实测-benchmark">📊 Benchmark</a>
</p>

</div>

---

## 在线工作台与图文演示

无需安装任何环境，点击即可打开托管在 Cloudflare Pages 的 **100% 浏览器端离线反混淆工作台**：

> 🌐 **在线体验地址**：**[https://ast-5ji.pages.dev/](https://ast-5ji.pages.dev/)**  
> *所有 Babel AST 解析、9 路 Pass 变换与 `Web Worker` 语义对拍均在你的本地浏览器完成，**零代码上传服务器**。*

### 1. 综合混淆一键还原 + 浏览器沙箱等价对拍

打开页面默认加载综合靶场 `06_combo_pipeline.js`（同时叠加 Unicode/十六进制、IIFE 常量数组、Hex 解码器、OB 对象花指令、`while-switch` 控制流平坦化与静态死分支），2 轮不动点收敛、体积缩减 **-43.7%**，点击右下角 **「运行前后语义对拍」** 自动在隔离 `Web Worker` 中校验多组输入输出 **100% 一致**：

<div align="center">
  <a href="https://ast-5ji.pages.dev/" target="_blank">
    <img src="docs/assets/workbench-overview.png" alt="safe-ast-deobfuscator 在线工作台全景演示" width="96%" />
  </a>
</div>

<br />

### 2. 语义等价对拍面板（浏览器 `Web Worker` / 本地 `node:vm`）

填入入口函数名（`--entry`）与多组调用参数 JSON（二维数组），工具会在隔离沙箱中双跑混淆前后代码并深度对比返回值（区分 `NaN` / `-0` / 对象键序与数组结构），内置 `2000ms` 超时熔断，防止死循环卡死页面：

<div align="center">
  <img src="docs/assets/verify-sandbox.png" alt="语义等价对拍沙箱结果特写" width="92%" />
</div>

<br />

### 3. 语义陷阱保护演示（“该动的动，危险边界绝不硬改”）

切换到内置陷阱样本 `05_scope_and_mutation_traps.js`（刻意混入条件 `var` 提升、`for-switch` 中间条件 `continue`、数组原地 `reverse()`、局部遮蔽 `NaN/Infinity`、死分支 `var` 提升等陷阱）。工具精准避开全部危险边界、安全完成 8 处合法归一化，沙箱对拍 **100% 等价通过**：

<div align="center">
  <img src="docs/assets/safety-traps-demo.png" alt="B1-B4 语义陷阱保护与对拍通过演示" width="96%" />
</div>

---

## 为什么选择 Soundness-First？

开源社区中大量 AST 反混淆脚本采用“一把梭”思路——直接 `eval` 执行提取出的解密函数、按变量名全局替换花指令、无视语句顺序盲目内联常量或删除分支。在真实复杂混淆脚本或状态机中，这种激进做法极易**静默破坏运行时语义**：代码看起来变短了，跑出来的签名/结果却错了，甚至直接报 `SyntaxError` / `ReferenceError`。

`safe-ast-deobfuscator` 将编译原理中的 **保守正确性（Soundness）** 作为第一原则：

| 核心能力 | 传统脚本常见问题 | `safe-ast-deobfuscator` 做法 |
| :--- | :--- | :--- |
| **静态解密求值** | 直接 `eval()` / `vm` 执行未校验代码，存在宿主污染与 RCE 风险 | 自研无副作用 AST 安全解释器（[src/safe-eval.js](src/safe-eval.js)），迭代上限保护 + 词法作用域隔离 |
| **常量与数组内联** | 忽略条件分支、`var` 提升与数组别名逃逸，静默篡改初值 | 强制校验支配顺序、无逃逸与只读引用，不安全即保守跳过 |
| **花指令与控制流** | 跨作用域同名覆盖；展平非尾部 `continue` 导致 `SyntaxError` | 按 Babel `Binding` 对象隔离；递归审计嵌套循环深度与跳转目标 |
| **结果可信度校验** | 仅靠肉眼看代码“像对了” | 内置 `node:vm` / `Web Worker` 双跑对拍（`--verify`），不等价直接报错拦截 |

---

## 快速上手（4 种使用方式）

### 方式 1：浏览器在线工作台（零安装，推荐）

直接打开 **[https://ast-5ji.pages.dev/](https://ast-5ji.pages.dev/)**，按 4 步即可上手：

1. **导入混淆源码**：从左上角下拉框选择 6 个内置靶场，或直接粘贴 / 拖拽本地 `.js` 文件进入左侧编辑区；
2. **自由编排 Pass**：点击 **「全量模式 (9 Pass)」** 或 **「保守模式 (`--safe`)」**，也可逐个勾选/取消底部 9 个 Pass 标签；
3. **执行并查看统计**：点击右上角蓝色 **「▶ 执行安全反混淆」**，实时查看耗时、字节压缩率、迭代轮次与每个 Pass 的精确命中数；
4. **验证与保存结果**：在底部填入函数名与 JSON 参数点击 **「⚡ 运行前后语义对拍」**，确认绿标通过后点击 **「写入到本地文件」** 或 **「浏览器下载 .js」**。

---

### 方式 2：本地 Web 工作台（支持直写 `./output/` 与 `node:vm` 对拍）

```bash
git clone https://github.com/judgedee777-del/safe-ast-deobfuscator.git
cd safe-ast-deobfuscator
npm install
npm run web
```

启动后访问 `http://127.0.0.1:8787`（纯 `node:http` 零额外后端框架依赖，仅监听本机回环地址）：
- 自动切换为 **`127.0.0.1 本地安全模式`**；
- 语义对拍在后端 Node.js 隔离 `node:vm` 沙箱执行；
- 点击「写入到本地文件」将安全输出至受控 `./output/` 目录（内置 `../` 路径穿越拦截，绝不覆盖源文件）。

---

### 方式 3：CLI 命令行工具（适合批处理与 CI 集成）

```bash
# 1. 全量安全反混淆（启用全部 9 个 Pass）并打印统计面板
node bin/safe-deob.js test/fixtures/06_combo_pipeline.js -o output/combo.deob.js --stats

# 2. 保守模式（仅执行字面量/数组/常量/纯解码/属性归一化，不改动控制流）
node bin/safe-deob.js input.js -o output/safe.js --safe

# 3. 按需精准组合指定 Pass，并输出机器可读 JSON 报告
node bin/safe-deob.js input.js -o output/custom.js \
  --passes literals,object-proxies,member-normalize --json

# 4. 反混淆 + node:vm 沙箱语义等价对拍（不等价则返回非零退出码且不写出错误文件）
node bin/safe-deob.js test/fixtures/06_combo_pipeline.js -o output/verified.js \
  --verify --entry encodePacket --inputs '[["auth",{"ok":true,"id":1}],["sync",[1,2,3]]]' --stats
```

<details>
<summary>📌 查看 CLI 命令行参数速查表与 JSON 输出示例</summary>

| 参数 | 说明 |
| :--- | :--- |
| `<input>` | 待反混淆的输入 JS 文件路径（禁止与 `-o` 指向同一路径） |
| `-o, --output <file>` | 反混淆后的输出文件路径 |
| `--safe` | 保守模式（仅启用 6 个无结构变更 Pass） |
| `--passes <p1,p2,...>` | 逗号分隔的自定义 Pass 列表 |
| `--max-passes <n>` | 不动点最大迭代轮次（默认 `12`） |
| `--stats` | 在终端打印各 Pass 命中统计与耗时 |
| `--json` | 输出结构化 JSON 报告（适合脚本管道消费） |
| `--verify` | 开启 `node:vm` 前后语义等价回归对拍 |
| `--entry <fn>` | 配合 `--verify` 指定待调用的入口函数名 |
| `--inputs <json\|file>` | 配合 `--verify` 指定二维参数数组 JSON 字符串或 JSON 文件路径 |

```json
{
  "ok": true,
  "durationMs": 11.33,
  "inputBytes": 1615,
  "outputBytes": 909,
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
const { deobfuscateCode, assertSemanticEquivalence } = require('./src/index.js');

const obfuscated = `
  function calcToken(seed) {
    var _p = { add: function (a, b) { return a + b; }, tag: '\\x76\\x31' };
    return _p['tag'] + ':' + _p['add'](seed, 0x10 - 6);
  }
`;

const { code, stats, durationMs } = deobfuscateCode(obfuscated, {
  safe: false,
  maxPasses: 12,
});

// 使用 node:vm 沙箱证明反混淆前后 100% 等价
assertSemanticEquivalence({
  obfuscated,
  deobfuscated: code,
  entryName: 'calcToken',
  inputs: [[0], [42], [100]],
});

console.log(`耗时 ${durationMs}ms，还原结果:\n${code}`);
```

---

## 实战案例：Before / After

以内置靶场 [test/fixtures/06_combo_pipeline.js](test/fixtures/06_combo_pipeline.js) 为例，一次性叠加 **6 种经典混淆手段**：

<table>
<tr>
<th width="50%">🔴 Before（混淆输入 · 1615 B）</th>
<th width="50%">🟢 After（2 轮收敛 · 909 B · -43.7%）</th>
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
  function hexDec(s) {
    if (!s) return "";
    var arr = [];
    var parts = s.split(",");
    for (var i = 0; i < parts.length; i++) {
      arr.push(
        String.fromCharCode(parseInt(parts[i], 16))
      );
    }
    return arr.join("");
  }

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

**沙箱对拍输出（前后完全一致）：**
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

## 架构管线与 9 个可插拔 Pass

```mermaid
flowchart LR
    A["混淆源码 Input JS"] --> B["@babel/parser\nAST 解析"]
    B --> C["多轮不动点 Pass 管线\nmaxPasses = 12"]
    subgraph C["可插拔模块化 Pass（--safe / --passes）"]
        direction TB
        P1["1. literals · Unicode/十六进制归一化"]
        P2["2. literal-arrays · 逃逸分析数组内联"]
        P3["3. const-bindings · 支配顺序常量传播"]
        P4["4. const-fold · 纯表达式静态折叠"]
        P5["5. pure-decoders · 无副作用解释器求值"]
        P6["6. object-proxies · Binding 隔离花指令还原"]
        P7["7. member-normalize · 合法属性点号归一化"]
        P8["8. dead-branches · 保留 var 提升死分支裁剪"]
        P9["9. control-flow · for/while-switch 安全展平"]
    end
    C --> D["@babel/generator\n可读源码生成"]
    D --> E{"可选沙箱对拍\nnode:vm / Web Worker"}
    E -- "100% 等价" --> F["写出清晰源码 + JSON 统计"]
    E -- "语义偏离" --> G["中断报错（拒绝写出错误文件）"]
```

| 序号 | Pass 名称 | 保守模式 (`--safe`) | 职责说明 |
| :---: | :--- | :---: | :--- |
| 1 | `literals` | ✅ | 归一化 `\uXXXX` / `\xXX` 转义字符串与 `0x` / `0b` / `0o` 进制数字 |
| 2 | `literal-arrays` | ✅ | 对经只读 + 无逃逸校验的 IIFE 常量数组执行安全下标内联 |
| 3 | `const-bindings` | ✅ | 在无条件同作用域且严格支配顺序下传播只读字符串常量 |
| 4 | `const-fold` | ✅ | 折叠无变量依赖的二元/一元/逻辑/三目/模板表达式与白名单静态调用 |
| 5 | `pure-decoders` | ✅ | 用零 `eval` 的纯 AST 解释器静态求值局部无副作用解码函数 |
| 6 | `object-proxies` | ⬜ | 按 `Binding` 隔离还原 OB 风格字符串、运算符、调用转发花指令对象 |
| 7 | `member-normalize` | ✅ | 将合法静态标识符形式的 `obj["prop"]` 与 `{"key": v}` 转为点号与裸键 |
| 8 | `dead-branches` | ⬜ | 裁剪静态真假 `if` 死分支，同时保护被弃分支内的 `var`/`function` 提升 |
| 9 | `control-flow` | ⬜ | 安全展平 `for-switch` 与 OB `while-switch (split)` 控制流平坦化 |

---

## 语义安全边界：拦截 5 类真实 JS 陷阱

以下 5 类高危边界全部固化在 [test/unit/safety.test.js](test/unit/safety.test.js) 与 [test/fixtures/05_scope_and_mutation_traps.js](test/fixtures/05_scope_and_mutation_traps.js) 中持续回归：

| 陷阱类别 | 典型反例代码 | 常见脚本为什么会改错 | 本项目防御策略 |
| :--- | :--- | :--- | :--- |
| **1. Babel `evaluate()` 越权读取提升 `var`** | `var a = s; var s = "ready";`<br>`if (flag) { var m = "on"; }` | Babel 内置 `path.evaluate()` 会无视语句顺序与条件分支直接读 `binding.init`，把 `undefined` 错折成常量 | `const-bindings` 强制检查无条件作用域与语句支配顺序；`const-fold` 拒绝将含 `ReferencedIdentifier` 的子树交给 `path.evaluate()` |
| **2. 控制流展平后的非尾部 `continue`/`break`** | `case 0: if (!flag) continue; f(); continue;` | 仅剥离末尾 `continue`，展平删掉外层 `for/while` 后直接抛出 `SyntaxError: Unsyntactic continue` | `control-flow` 递归追踪嵌套循环深度，发现指向外层平坦化循环的中间跳转立即放弃展平 |
| **3. 解释器原地变异与特殊数值精度** | `arr.reverse(); return arr.join("");`<br>`var NaN = 999; Number.isNaN(0 / 0)` | 浅拷贝 `reverse()` 会算反结果；把 `0/0` 折成 `NaN` 标识符会命中局部遮蔽变量，`-0` 折成 `0` 破坏 `Object.is` | `safe-eval.js` 在私有数组上遵循原生原地变异语义；`isFoldablePrimitive` 严格过滤 `NaN`/`Infinity`/`-0` |
| **4. 死分支裁剪丢失 `var`/`function` 提升** | `if (false) { var tag = "x"; }`<br>`return typeof tag;` | 整块删除 `if (false)` 会移除 `var tag` 声明提升，导致运行期抛出 `ReferenceError` | `dead-branches` 扫描被弃分支，一旦包含外层可见的 `var` 或 `FunctionDeclaration` 即保守跳过 |
| **5. OB 花指令同名污染 & 数组逃逸** | 两处作用域定义同名 `_0x1`；<br>`const x = r; x[0] = "evil";` | 用变量名字符串作 Map Key 会跨作用域覆盖；不做逃逸分析会错把可变数组当常量内联 | 花指令按 Babel `Binding` 对象隔离，并对所有数组/代理对象执行只读 + 写上下文 + 无逃逸校验 |

---

## 实测 Benchmark

在 Node.js `v22.16.0` 下执行 `npm run bench`（6 份完全脱敏的算法靶场端到端反混淆 + `node:vm` 对拍）：

| 靶场样本 | 混淆类型 | 体积变化 (B) | Switch 节点 | 迭代轮次 | 命中操作 | 耗时 (ms) | 语义等价 |
| :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| `01_string_array_xor.js` | 常量数组 + 链式 XOR | 962 → 900 | 0 → 0 | 3 | 16 | 42.76 | ✅ PASS (3) |
| `02_object_proxy_ob.js` | OB 对象花指令 + 进制/Unicode | 1284 → 735 | 0 → 0 | 2 | 34 | 13.68 | ✅ PASS (2) |
| `03_cf_flatten_array.js` | `for-switch` 数组派发平坦化 | 1351 → 940 | 1 → 0 | 2 | 16 | 16.57 | ✅ PASS (2) |
| `04_cf_flatten_while.js` | `while-switch (split)` + 死分支 | 874 → 422 | 1 → 0 | 2 | 9 | 6.74 | ✅ PASS (2) |
| `05_scope_and_mutation_traps.js` | B1~B4 语义陷阱混合样本 | 2227 → 2205 | **1 → 1** | 3 | 8 | 15.01 | ✅ PASS (2) |
| `06_combo_pipeline.js` | 全套混淆叠加协议编解码 | 1615 → 909 | 1 → 0 | 2 | 24 | 11.33 | ✅ PASS (2) |

---

## 5 层自动化测试金字塔

零第三方测试框架依赖，基于 Node.js 原生 `node:test` + `node:vm` 构建 **41 项全绿回归测试**：

```bash
npm test       # 运行全部 5 层共 41 项自动化测试
npm run bench  # 运行 6 个脱敏靶场的 Benchmark 与语义等价对拍
```

- **L1 正向单元测试**（[test/unit/positive.test.js](test/unit/positive.test.js)，11 项）：覆盖全部 9 个 Pass 的标准混淆化简。
- **L2 安全边界负面测试**（[test/unit/safety.test.js](test/unit/safety.test.js)，13 项）：覆盖逃逸分析、写上下文、作用域遮蔽及 B1~B4 全部陷阱。
- **L3 `node:vm` 语义等价回归**（[test/semantic.test.js](test/semantic.test.js)，6 项）：6 份脱敏靶场前后双跑严格比对。
- **L4 CLI 与鲁棒性集成**（[test/cli.test.js](test/cli.test.js)，6 项）：防误覆盖、语法错误非零退出、死循环超时拦截、`--safe`/`--passes`/`--stats`/`--verify`。
- **L5 Web 工作台与路径安全**（[test/web.test.js](test/web.test.js)，5 项）：前端托管、反混淆与对拍接口、安全写出 `./output/` 与 `../` 路径穿越拦截。

---

## 自行部署到 Cloudflare Pages

前端工作台支持 **本地 Node API / 云端离线浏览器双模式自动适配**，零后端代码执行风险：

```bash
# 构建 100% 自托管离线静态包（产出 ./dist，不依赖外部 CDN）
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
│   ├── core.js                  # 浏览器/Node 通用纯 AST 调度引擎
│   ├── index.js                 # Node.js SDK 入口（含文件 IO 与 vm 对拍导出）
│   ├── safe-eval.js             # 零 eval 无副作用 AST 安全解释器
│   ├── passes/                  # 9 个可插拔独立 AST Pass
│   ├── verify/semantic-check.js # node:vm 隔离沙箱语义等价回归器
│   └── web/server.js            # 零依赖 node:http 本地工作台服务端
├── web/                         # 双模式交互前端（index.html / app.js / verify-worker.js）
├── scripts/                     # 静态包构建器（build-web.js）与 Benchmark 脚本
├── test/                        # 5 层测试金字塔（41 项）+ 6 个脱敏混淆靶场
└── docs/assets/                 # Hero Banner 与工作台高清实机演示截图
```

---

## 免责声明（Disclaimer）

本项目仅用于 **JavaScript 编译原理学习、静态程序分析研究、代码审计与合法授权范围内的安全评估**。仓库中所有测试与靶场样本均为独立编写的通用算法代码，不包含任何第三方商业产品源码。请严格遵守所在国家与地区的法律法规，切勿用于任何未经授权的逆向或破坏行为。

## License

[MIT](LICENSE)
