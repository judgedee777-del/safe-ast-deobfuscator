'use strict';

const traverse = require('@babel/traverse').default;
const types = require('@babel/types');

function stripTrailingLoopJumps(statements) {
  const result = statements.slice();
  while (result.length > 0) {
    const last = result[result.length - 1];
    const bareContinue = types.isContinueStatement(last) && !last.label;
    const bareBreak = types.isBreakStatement(last) && !last.label;
    if (!bareContinue && !bareBreak) break;
    result.pop();
  }
  return result;
}

function readSwitchDispatch(switchNode) {
  const discriminant = switchNode.discriminant;
  if (!types.isMemberExpression(discriminant) || !discriminant.computed) return null;
  if (!types.isIdentifier(discriminant.object)) return null;
  const update = discriminant.property;
  if (!types.isUpdateExpression(update) || update.operator !== '++' || update.prefix) return null;
  if (!types.isIdentifier(update.argument)) return null;
  return {
    arrayName: discriminant.object.name,
    indexName: update.argument.name,
    updateNode: update,
  };
}

function findDispatchSwitch(bodyNode) {
  if (types.isSwitchStatement(bodyNode)) return bodyNode;
  if (!types.isBlockStatement(bodyNode)) return null;
  let found = null;
  for (const statement of bodyNode.body) {
    if (types.isSwitchStatement(statement)) {
      if (found) return null;
      found = statement;
    } else if (
      !types.isBreakStatement(statement)
      && !types.isContinueStatement(statement)
      && !types.isEmptyStatement(statement)
    ) {
      return null;
    }
  }
  return found;
}

/**
 * 解析派发序列表达式：支持数字/字符串数组字面量，以及 OB 经典 `"2|0|1".split("|")` 形态。
 */
function parseOrderExpression(exprNode) {
  if (types.isArrayExpression(exprNode)) {
    const values = [];
    for (const element of exprNode.elements) {
      if (types.isNumericLiteral(element) && Number.isInteger(element.value)) {
        values.push(element.value);
      } else if (types.isStringLiteral(element)) {
        values.push(element.value);
      } else {
        return null;
      }
    }
    return values;
  }

  if (
    types.isCallExpression(exprNode)
    && types.isMemberExpression(exprNode.callee)
    && types.isStringLiteral(exprNode.callee.object)
    && (
      (!exprNode.callee.computed && types.isIdentifier(exprNode.callee.property, { name: 'split' }))
      || (exprNode.callee.computed && types.isStringLiteral(exprNode.callee.property, { value: 'split' }))
    )
    && exprNode.arguments.length === 1
    && types.isStringLiteral(exprNode.arguments[0])
  ) {
    return exprNode.callee.object.value.split(exprNode.arguments[0].value);
  }

  return null;
}

function readOrderFromForInit(initNode, arrayName, indexName) {
  if (!types.isVariableDeclaration(initNode)) return null;
  let order = null;
  let startIndex = null;
  for (const declaration of initNode.declarations) {
    if (!types.isIdentifier(declaration.id)) continue;
    if (declaration.id.name === arrayName) {
      order = parseOrderExpression(declaration.init);
    } else if (
      declaration.id.name === indexName
      && types.isNumericLiteral(declaration.init)
      && Number.isInteger(declaration.init.value)
    ) {
      startIndex = declaration.init.value;
    }
  }
  if (order === null || startIndex === null) return null;
  return { order, startIndex, cleanupPaths: [] };
}

/**
 * 解析 while(true) 之前绑定的 seq 与 idx 声明，并确保二者除派发点外没有任何其他读写引用。
 */
function readOrderFromScopeBindings(loopPath, arrayName, indexName, updateNode) {
  const arrayBinding = loopPath.scope.getBinding(arrayName);
  const indexBinding = loopPath.scope.getBinding(indexName);
  if (!arrayBinding || !indexBinding) return null;
  if (!arrayBinding.path.isVariableDeclarator() || !indexBinding.path.isVariableDeclarator()) {
    return null;
  }

  // seq 必须不可变且仅被该 switch 派发引用一次
  if (!arrayBinding.constant || arrayBinding.referencePaths.length !== 1) return null;
  if (!arrayBinding.referencePaths[0].findParent((p) => p === loopPath)) return null;

  // idx 仅允许在 switch 的 idx++ 处唯一一次读写，无其他引用或修改
  // 注：Babel 对 UpdateExpression(idx++) 会同时记入 referencePaths 与 constantViolations
  const onlyUsedAtUpdate = indexBinding.referencePaths.every(
    (refPath) => refPath.parentPath && refPath.parentPath.node === updateNode,
  );
  if (
    !onlyUsedAtUpdate
    || indexBinding.constantViolations.length !== 1
    || indexBinding.constantViolations[0].node !== updateNode
  ) {
    return null;
  }

  const order = parseOrderExpression(arrayBinding.path.node.init);
  const idxInit = indexBinding.path.node.init;
  if (order === null || !types.isNumericLiteral(idxInit) || !Number.isInteger(idxInit.value)) {
    return null;
  }

  return {
    order,
    startIndex: idxInit.value,
    cleanupPaths: [arrayBinding.path, indexBinding.path],
  };
}

/**
 * 修复 B2：递归检查单个 case 剥离尾部跳转后的剩余语句中，是否存在指向外层循环/switch 的非尾部 continue 或 break。
 * - 内层嵌套循环（如 for/while）中的 continue/break 指向内层循环，属于安全用法；
 * - 直接指向外层平坦化循环/switch 的条件 continue/break 在展平后会造成 SyntaxError 或逻辑跳转失效，必须拒绝展平。
 */
function containsUnsafeControlJump(statements) {
  function scan(node, loopDepth, switchDepth) {
    if (!node || typeof node !== 'object') return false;
    if (types.isFunction(node)) return false;

    if (types.isContinueStatement(node)) {
      if (node.label || loopDepth === 0) return true;
      return false;
    }
    if (types.isBreakStatement(node)) {
      if (node.label || (loopDepth === 0 && switchDepth === 0)) return true;
      return false;
    }

    const nextLoopDepth = (
      types.isForStatement(node)
      || types.isWhileStatement(node)
      || types.isDoWhileStatement(node)
      || types.isForInStatement(node)
      || types.isForOfStatement(node)
    ) ? loopDepth + 1 : loopDepth;
    const nextSwitchDepth = types.isSwitchStatement(node) ? switchDepth + 1 : switchDepth;

    const keys = types.VISITOR_KEYS[node.type] || [];
    for (const key of keys) {
      const child = node[key];
      if (Array.isArray(child)) {
        for (const item of child) {
          if (scan(item, nextLoopDepth, nextSwitchDepth)) return true;
        }
      } else if (child && typeof child === 'object') {
        if (scan(child, nextLoopDepth, nextSwitchDepth)) return true;
      }
    }
    return false;
  }

  for (const stmt of statements) {
    if (scan(stmt, 0, 0)) return true;
  }
  return false;
}

function isAlwaysTrueTest(testNode) {
  if (!testNode) return true;
  if (types.isBooleanLiteral(testNode) && testNode.value === true) return true;
  if (types.isNumericLiteral(testNode) && testNode.value !== 0) return true;
  return false;
}

function tryFlattenLoop(loopPath, parsed, dispatch, switchNode, stats) {
  const caseMap = new Map();
  for (const switchCase of switchNode.cases) {
    if (!switchCase.test) return false; // 存在 default 分支时拒绝展平
    let key = null;
    if (types.isNumericLiteral(switchCase.test) && Number.isInteger(switchCase.test.value)) {
      key = switchCase.test.value;
    } else if (types.isStringLiteral(switchCase.test)) {
      key = switchCase.test.value;
    } else {
      return false;
    }
    if (caseMap.has(key)) return false;
    caseMap.set(key, switchCase.consequent);
  }

  // 检查循环体内是否存在额外篡改派发数组或索引变量的操作
  let unsafeMutation = false;
  loopPath.traverse({
    'AssignmentExpression|UpdateExpression'(mutationPath) {
      const target = mutationPath.isAssignmentExpression()
        ? mutationPath.node.left
        : mutationPath.node.argument;
      if (!types.isIdentifier(target)) return;
      if (target.name !== dispatch.indexName && target.name !== dispatch.arrayName) return;
      if (mutationPath.node === dispatch.updateNode) return;
      unsafeMutation = true;
      mutationPath.stop();
    },
  });
  if (unsafeMutation) return false;

  const flattened = [];
  for (const stepValue of parsed.order.slice(parsed.startIndex)) {
    if (!caseMap.has(stepValue)) return false;
    const stripped = stripTrailingLoopJumps(caseMap.get(stepValue));
    if (containsUnsafeControlJump(stripped)) {
      return false;
    }
    for (const statement of stripped) {
      flattened.push(types.cloneNode(statement, true));
    }
  }

  if (flattened.length === 0) {
    loopPath.remove();
  } else {
    loopPath.replaceWithMultiple(flattened);
  }

  for (const cleanupPath of parsed.cleanupPaths) {
    if (!cleanupPath.removed) {
      cleanupPath.remove();
    }
  }

  stats.flattenedSwitches += 1;
  return true;
}

/**
 * Pass: control-flow
 * 安全展平 for-switch 与 while-switch（数组派发与 split("|") 派发）控制流平坦化。
 * 严格拦截：索引篡改、default 分支、以及 case 内部非尾部 continue/break（修复 B2）。
 */
function runControlFlowPass(ast, stats) {
  let changed = false;

  traverse(ast, {
    Program(programPath) {
      programPath.scope.crawl();
    },
    ForStatement(forPath) {
      const node = forPath.node;
      if (!forPath.inList || node.update || !isAlwaysTrueTest(node.test)) return;

      const switchNode = findDispatchSwitch(node.body);
      if (!switchNode) return;
      const dispatch = readSwitchDispatch(switchNode);
      if (!dispatch) return;

      const parsed = readOrderFromForInit(node.init, dispatch.arrayName, dispatch.indexName);
      if (!parsed) return;

      if (tryFlattenLoop(forPath, parsed, dispatch, switchNode, stats)) {
        changed = true;
      }
    },
    WhileStatement(whilePath) {
      const node = whilePath.node;
      if (!whilePath.inList || !isAlwaysTrueTest(node.test)) return;

      const switchNode = findDispatchSwitch(node.body);
      if (!switchNode) return;
      const dispatch = readSwitchDispatch(switchNode);
      if (!dispatch) return;

      const parsed = readOrderFromScopeBindings(
        whilePath,
        dispatch.arrayName,
        dispatch.indexName,
        dispatch.updateNode,
      );
      if (!parsed) return;

      if (tryFlattenLoop(whilePath, parsed, dispatch, switchNode, stats)) {
        changed = true;
      }
    },
  });

  return changed;
}

module.exports = {
  name: 'control-flow',
  run: runControlFlowPass,
};
