'use strict';

const traverse = require('@babel/traverse').default;
const types = require('@babel/types');

const {
  UNSUPPORTED,
  SafeEnvironment,
  isFoldablePrimitive,
  evaluateStaticExpression,
} = require('../safe-eval.js');

/**
 * 检查表达式子树是否不含任何外部变量引用。
 * 重要安全守卫（修复 B1）：
 * Babel 内置 path.evaluate() 会无视语句先后顺序与条件分支，盲目读取 var 绑定的 init 值，
 * 导致 `var a = b; var b = "x";` 或 `if (flag) { var b = "x"; }` 中的 `b === undefined` 被错误折叠。
 * 变量常量传播已由 const-bindings Pass 按严格支配关系安全完成，因此此处仅折叠无标识符依赖的纯字面量表达式。
 */
function hasNoReferencedIdentifiers(expressionPath) {
  if (expressionPath.isReferencedIdentifier()) return false;
  let hasRef = false;
  expressionPath.traverse({
    ReferencedIdentifier(idPath) {
      hasRef = true;
      idPath.stop();
    },
  });
  return !hasRef;
}

/**
 * Pass: const-fold
 * 折叠可静态确定的纯字面量常量表达式及无副作用内置纯调用（如 ["a","b"].join("")）。
 * 修复 B1 + B3：
 * - 禁止 Babel evaluate() 越过支配分析读取变量绑定；
 * - 通过 isFoldablePrimitive 屏蔽 NaN / Infinity / -0，避免遮蔽或精度失真。
 */
function runConstFoldPass(ast, stats) {
  let changed = false;

  const foldExpression = {
    exit(expressionPath) {
      if (!hasNoReferencedIdentifiers(expressionPath)) {
        return;
      }
      const evaluation = expressionPath.evaluate();
      if (!evaluation.confident || !isFoldablePrimitive(evaluation.value)) {
        return;
      }
      const replacement = types.valueToNode(evaluation.value);
      if (types.isNodesEquivalent(expressionPath.node, replacement)) {
        return;
      }
      expressionPath.replaceWith(replacement);
      stats.foldedExpressions += 1;
      changed = true;
    },
  };

  traverse(ast, {
    BinaryExpression: foldExpression,
    UnaryExpression: foldExpression,
    LogicalExpression: foldExpression,
    ConditionalExpression: foldExpression,
    TemplateLiteral: foldExpression,
    CallExpression: {
      exit(callPath) {
        const value = evaluateStaticExpression(callPath.node, new SafeEnvironment());
        if (value === UNSUPPORTED || !isFoldablePrimitive(value)) {
          return;
        }
        const replacement = types.valueToNode(value);
        if (types.isNodesEquivalent(callPath.node, replacement)) {
          return;
        }
        callPath.replaceWith(replacement);
        stats.foldedExpressions += 1;
        changed = true;
      },
    },
  });

  return changed;
}

module.exports = {
  name: 'const-fold',
  run: runConstFoldPass,
};
