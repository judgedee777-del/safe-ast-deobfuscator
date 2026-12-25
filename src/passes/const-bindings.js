'use strict';

const traverse = require('@babel/traverse').default;
const types = require('@babel/types');

const { primitiveLiteralValue } = require('../safe-eval.js');

/**
 * 判断声明语句是否无条件位于绑定所属作用域的顶层语句列表中（不处于 if/switch/循环/try 内）。
 * 修复 B1：杜绝 `if (flag) { var s = "x"; }` 或 `if (false) { var s = "x"; }` 被误当成必经初始化常量内联。
 */
function getUnconditionalScopeBody(declStmt, scopePath) {
  const parentPath = declStmt.parentPath;
  if (!parentPath) return null;

  const isProgramBody = scopePath.isProgram() && parentPath === scopePath;
  const isBlockBody = scopePath.isBlockStatement() && parentPath === scopePath;
  const isFunctionBody = scopePath.isFunction()
    && parentPath.isBlockStatement()
    && parentPath.parentPath === scopePath;

  if (!isProgramBody && !isBlockBody && !isFunctionBody) {
    return null;
  }

  const body = parentPath.node.body;
  return Array.isArray(body) ? { bodyPath: parentPath, body } : null;
}

/**
 * 确认引用点在执行顺序上严格位于初始化之后：
 * - 拒绝引用出现在早于声明的语句中（防止 var 提升前读取 undefined 被误内联）；
 * - 拒绝引用位于可提前调用的 FunctionDeclaration 中（防止提升函数在初始化前被调用）。
 */
function isDefinitelyAfterInit(declaratorPath, declStmt, scopeBodyInfo, referencePath) {
  let cursor = referencePath;
  let crossedHoistedFunction = false;

  while (cursor && cursor.parentPath !== scopeBodyInfo.bodyPath) {
    if (cursor.isFunctionDeclaration()) {
      crossedHoistedFunction = true;
    }
    cursor = cursor.parentPath;
  }
  if (!cursor) return false;

  const declIndex = scopeBodyInfo.body.indexOf(declStmt.node);
  const refIndex = scopeBodyInfo.body.indexOf(cursor.node);
  if (declIndex < 0 || refIndex < 0) return false;

  // 若引用在同一个作用域的顶层 FunctionDeclaration 内部，该函数可在声明之前就被调用
  if (cursor.isFunctionDeclaration() || crossedHoistedFunction) {
    return false;
  }

  if (refIndex > declIndex) {
    return true;
  }

  // 同一个 VariableDeclaration 内，仅允许后续 declarator 引用前置 declarator
  if (refIndex === declIndex && declStmt.isVariableDeclaration()) {
    const declarations = declStmt.node.declarations;
    const declPos = declarations.indexOf(declaratorPath.node);
    const refDecl = referencePath.findParent((p) => p.isVariableDeclarator() && p.parentPath === declStmt);
    if (!refDecl) return false;
    return declarations.indexOf(refDecl.node) > declPos;
  }

  return false;
}

/**
 * Pass: const-bindings
 * 仅对“无条件执行 + 不可变 + 严格先初始化后读取”的字符串常量绑定执行安全内联。
 */
function runConstBindingsPass(ast, stats) {
  let changed = false;

  traverse(ast, {
    Program(programPath) {
      programPath.scope.crawl();
    },
    VariableDeclarator(declaratorPath) {
      const idPath = declaratorPath.get('id');
      if (!idPath.isIdentifier()) return;

      const initPath = declaratorPath.get('init');
      if (!initPath.node) return;

      const literal = primitiveLiteralValue(initPath.node);
      if (!literal.supported || typeof literal.value !== 'string') return;

      const binding = declaratorPath.scope.getBinding(idPath.node.name);
      if (
        !binding
        || !binding.constant
        || binding.constantViolations.length > 0
        || binding.referencePaths.length === 0
      ) {
        return;
      }

      const declStmt = declaratorPath.parentPath;
      if (!declStmt.isVariableDeclaration()) return;

      const scopeBodyInfo = getUnconditionalScopeBody(declStmt, binding.scope.path);
      if (!scopeBodyInfo) return;

      let replaced = 0;
      for (const referencePath of binding.referencePaths) {
        if (!referencePath.isIdentifier() || !referencePath.isReferencedIdentifier()) {
          continue;
        }
        if (!isDefinitelyAfterInit(declaratorPath, declStmt, scopeBodyInfo, referencePath)) {
          continue;
        }
        referencePath.replaceWith(types.stringLiteral(literal.value));
        replaced += 1;
      }

      if (replaced > 0) {
        stats.inlinedConstants += replaced;
        changed = true;
      }
    },
  });

  return changed;
}

module.exports = {
  name: 'const-bindings',
  run: runConstBindingsPass,
  getUnconditionalScopeBody,
  isDefinitelyAfterInit,
};
