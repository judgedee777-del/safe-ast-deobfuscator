'use strict';

const traverse = require('@babel/traverse').default;
const types = require('@babel/types');

/**
 * 检查被丢弃的死分支内是否存在 var 或 FunctionDeclaration 声明提升。
 * 修复 B4：若存在声明提升，删除整块分支会导致后续 typeof/访问抛出 ReferenceError，必须保守跳过。
 */
function hasHoistedDeclaration(branchPath) {
  if (!branchPath || !branchPath.node) return false;
  if (
    (branchPath.isVariableDeclaration() && branchPath.node.kind === 'var')
    || branchPath.isFunctionDeclaration()
  ) {
    return true;
  }

  let found = false;
  branchPath.traverse({
    Function(innerPath) {
      // 函数体内部的 var 不会提升到外层作用域
      innerPath.skip();
    },
    VariableDeclaration(varPath) {
      if (varPath.node.kind === 'var') {
        found = true;
        varPath.stop();
      }
    },
    FunctionDeclaration(fnPath) {
      found = true;
      fnPath.stop();
    },
  });
  return found;
}

function hasLexicalDeclarationInBlock(blockNode) {
  return blockNode.body.some(
    (stmt) =>
      (types.isVariableDeclaration(stmt) && stmt.kind !== 'var')
      || types.isClassDeclaration(stmt)
      || types.isFunctionDeclaration(stmt),
  );
}

/**
 * 仅对无副作用的纯静态条件（字面量或静态可求值纯表达式）裁剪死分支。
 */
function isPureTestExpression(testPath) {
  if (
    testPath.isBooleanLiteral()
    || testPath.isNumericLiteral()
    || testPath.isStringLiteral()
    || testPath.isNullLiteral()
  ) {
    return true;
  }
  let pure = true;
  testPath.traverse({
    'CallExpression|NewExpression|AssignmentExpression|UpdateExpression|TaggedTemplateExpression|AwaitExpression|YieldExpression|MemberExpression|Identifier'(
      p,
    ) {
      pure = false;
      p.stop();
    },
  });
  return pure;
}

/**
 * Pass: dead-branches
 * 保守裁剪静态确定为恒真/恒假的 if 分支，严格保护被丢弃分支中的 var/function 声明提升。
 */
function runDeadBranchesPass(ast, stats) {
  let changed = false;

  traverse(ast, {
    IfStatement: {
      exit(ifPath) {
        const testPath = ifPath.get('test');
        if (!isPureTestExpression(testPath)) return;

        const evaluation = testPath.evaluate();
        if (!evaluation.confident) return;

        const isTruthy = Boolean(evaluation.value);
        const takenPath = isTruthy ? ifPath.get('consequent') : ifPath.get('alternate');
        const discardedPath = isTruthy ? ifPath.get('alternate') : ifPath.get('consequent');

        if (discardedPath.node && hasHoistedDeclaration(discardedPath)) {
          return;
        }

        if (!takenPath.node) {
          ifPath.remove();
        } else if (
          takenPath.isBlockStatement()
          && ifPath.inList
          && !hasLexicalDeclarationInBlock(takenPath.node)
        ) {
          if (takenPath.node.body.length === 0) {
            ifPath.remove();
          } else {
            ifPath.replaceWithMultiple(takenPath.node.body);
          }
        } else {
          ifPath.replaceWith(takenPath.node);
        }

        stats.prunedBranches += 1;
        changed = true;
      },
    },
  });

  return changed;
}

module.exports = {
  name: 'dead-branches',
  run: runDeadBranchesPass,
};
