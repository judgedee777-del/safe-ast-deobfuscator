'use strict';

const traverse = require('@babel/traverse').default;
const types = require('@babel/types');

const { primitiveLiteralValue } = require('../safe-eval.js');
const { getUnconditionalScopeBody, isDefinitelyAfterInit } = require('./const-bindings.js');

function getStaticPropertyKey(propertyNode) {
  if (propertyNode.computed) {
    return types.isStringLiteral(propertyNode.key) ? propertyNode.key.value : null;
  }
  if (types.isIdentifier(propertyNode.key)) return propertyNode.key.name;
  if (types.isStringLiteral(propertyNode.key)) return propertyNode.key.value;
  return null;
}

function getMemberPropertyName(memberPath) {
  if (memberPath.node.computed) {
    return memberPath.get('property').isStringLiteral()
      ? memberPath.node.property.value
      : null;
  }
  return memberPath.get('property').isIdentifier()
    ? memberPath.node.property.name
    : null;
}

function isWriteContext(memberPath) {
  const parentPath = memberPath.parentPath;
  return (
    (parentPath.isAssignmentExpression() && parentPath.get('left') === memberPath)
    || (parentPath.isUpdateExpression() && parentPath.get('argument') === memberPath)
    || (
      parentPath.isUnaryExpression({ operator: 'delete' })
      && parentPath.get('argument') === memberPath
    )
  );
}

/**
 * 校验单行返回包装函数是否纯净且适合安全内联：
 * - 仅引用自身形参或原始字面量；
 * - 每个形参最多出现 1 次，且在表达式中的出现顺序与形参表一致（确保实参求值顺序与副作用次数完全不变）。
 */
function parseSafeWrapperFunction(fnPath) {
  const params = fnPath.node.params;
  if (!params.every((p) => types.isIdentifier(p))) return null;
  const paramNames = params.map((p) => p.name);
  const paramIndex = new Map(paramNames.map((n, i) => [n, i]));

  let returnExprPath = null;
  if (fnPath.isArrowFunctionExpression() && !types.isBlockStatement(fnPath.node.body)) {
    returnExprPath = fnPath.get('body');
  } else if (fnPath.get('body').isBlockStatement()) {
    const bodyPaths = fnPath.get('body.body');
    if (bodyPaths.length !== 1 || !bodyPaths[0].isReturnStatement() || !bodyPaths[0].node.argument) {
      return null;
    }
    returnExprPath = bodyPaths[0].get('argument');
  } else {
    return null;
  }

  let safe = true;
  const seenCounts = new Map();
  let lastParamOrder = -1;

  const inspectNode = (path) => {
    if (!safe) return;
    if (
      path.isFunction()
      || path.isThisExpression()
      || path.isNewExpression()
      || path.isAssignmentExpression()
      || path.isUpdateExpression()
      || path.isAwaitExpression()
      || path.isYieldExpression()
      || path.isSpreadElement()
    ) {
      safe = false;
      path.stop();
      return;
    }
    if (path.isReferencedIdentifier()) {
      const name = path.node.name;
      if (!paramIndex.has(name)) {
        safe = false;
        path.stop();
        return;
      }
      const order = paramIndex.get(name);
      const count = (seenCounts.get(name) || 0) + 1;
      if (count > 1 || order < lastParamOrder) {
        // 形参重复使用或乱序会导致含副作用实参重复求值或顺序变化，保守放弃
        safe = false;
        path.stop();
        return;
      }
      seenCounts.set(name, count);
      lastParamOrder = order;
    }
  };

  inspectNode(returnExprPath);
  if (safe) {
    returnExprPath.traverse({
      enter: inspectNode,
    });
  }

  if (!safe) return null;

  return {
    kind: 'wrapper',
    paramNames,
    templateAst: types.cloneNode(returnExprPath.node, true),
  };
}

/**
 * 将模板表达式中的形参替换为对应的调用实参节点。
 */
function instantiateWrapper(wrapper, argNodes) {
  const paramMap = new Map();
  for (let i = 0; i < wrapper.paramNames.length; i += 1) {
    paramMap.set(wrapper.paramNames[i], argNodes[i]);
  }

  const root = types.cloneNode(wrapper.templateAst, true);
  // 用小型 AST 递归替换，避免对非完整 Program 调用 traverse 导致缺失 Scope
  function replaceIdentifiers(node) {
    if (!node || typeof node !== 'object') return node;
    if (types.isIdentifier(node) && paramMap.has(node.name)) {
      return types.cloneNode(paramMap.get(node.name), true);
    }
    const keys = types.VISITOR_KEYS[node.type] || [];
    for (const key of keys) {
      const child = node[key];
      if (Array.isArray(child)) {
        for (let i = 0; i < child.length; i += 1) {
          if (child[i]) child[i] = replaceIdentifiers(child[i]);
        }
      } else if (child && typeof child === 'object') {
        // 非计算属性的成员名（如 a.b 的 b）不可当作变量名替换
        if (
          (types.isMemberExpression(node) && !node.computed && key === 'property')
          || (types.isObjectProperty(node) && !node.computed && key === 'key')
        ) {
          continue;
        }
        node[key] = replaceIdentifiers(child);
      }
    }
    return node;
  }

  return replaceIdentifiers(root);
}

/**
 * Pass: object-proxies
 * 按 Babel Binding（词法作用域精确隔离，修复 B4）收集并还原 OB 风格对象花指令。
 */
function runObjectProxiesPass(ast, stats) {
  const proxiesByBinding = new Map();

  traverse(ast, {
    Program(programPath) {
      programPath.scope.crawl();
    },
    VariableDeclarator(declaratorPath) {
      const idPath = declaratorPath.get('id');
      const initPath = declaratorPath.get('init');
      if (!idPath.isIdentifier() || !initPath.isObjectExpression()) return;

      const properties = initPath.get('properties');
      if (properties.length === 0) return;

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

      // 逃逸与写入检查：每一处引用都必须是初始化之后的只读静态成员访问
      const allSafeReads = binding.referencePaths.every((refPath) => {
        if (!isDefinitelyAfterInit(declaratorPath, declStmt, scopeBodyInfo, refPath)) {
          return false;
        }
        const memberPath = refPath.parentPath;
        if (
          !memberPath.isMemberExpression()
          || memberPath.get('object') !== refPath
          || isWriteContext(memberPath)
        ) {
          return false;
        }
        return getMemberPropertyName(memberPath) !== null;
      });
      if (!allSafeReads) return;

      // 统计属性键频次，存在同名重复键时保守跳过该键以避免覆盖歧义
      const keyCounts = new Map();
      for (const propPath of properties) {
        if (!propPath.isObjectProperty()) continue;
        const key = getStaticPropertyKey(propPath.node);
        if (key !== null) {
          keyCounts.set(key, (keyCounts.get(key) || 0) + 1);
        }
      }

      // 解析对象内可安全还原的属性（原始字面量或无副作用单行包装函数）
      const entries = new Map();
      const propPaths = new Map();
      let allPropertiesPure = true;
      for (const propPath of properties) {
        if (!propPath.isObjectProperty()) {
          allPropertiesPure = false;
          continue;
        }
        const key = getStaticPropertyKey(propPath.node);
        if (!key || keyCounts.get(key) > 1) {
          allPropertiesPure = false;
          continue;
        }
        const valuePath = propPath.get('value');
        const literal = primitiveLiteralValue(valuePath.node);
        if (literal.supported) {
          entries.set(key, { kind: 'literal', value: literal.value });
          propPaths.set(key, propPath);
          continue;
        }
        if (valuePath.isFunctionExpression() || valuePath.isArrowFunctionExpression()) {
          const wrapper = parseSafeWrapperFunction(valuePath);
          if (wrapper) {
            entries.set(key, wrapper);
            propPaths.set(key, propPath);
            continue;
          }
        }
        allPropertiesPure = false;
      }

      if (entries.size > 0) {
        proxiesByBinding.set(binding, { declaratorPath, entries, propPaths, allPropertiesPure });
      }
    },
  });

  if (proxiesByBinding.size === 0) return false;

  let changed = false;

  // 先在 exit 阶段自底向上替换嵌套花指令调用（如 _0x.add(_0x.tag, _0x.mul(a, b))）
  traverse(ast, {
    CallExpression: {
      exit(callPath) {
        const calleePath = callPath.get('callee');
        if (!calleePath.isMemberExpression() || !calleePath.get('object').isIdentifier()) return;

        const binding = calleePath.scope.getBinding(calleePath.node.object.name);
        const proxyInfo = binding && proxiesByBinding.get(binding);
        if (!proxyInfo) return;

        const propName = getMemberPropertyName(calleePath);
        const entry = propName !== null ? proxyInfo.entries.get(propName) : null;
        if (!entry || entry.kind !== 'wrapper') return;

        const args = callPath.node.arguments;
        if (
          args.length !== entry.paramNames.length
          || args.some((arg) => types.isSpreadElement(arg))
        ) {
          return;
        }

        const inlined = instantiateWrapper(entry, args);
        callPath.replaceWith(inlined);
        stats.restoredProxies += 1;
        changed = true;
      },
    },
    MemberExpression: {
      exit(memberPath) {
        if (!memberPath.get('object').isIdentifier() || isWriteContext(memberPath)) return;

        const binding = memberPath.scope.getBinding(memberPath.node.object.name);
        const proxyInfo = binding && proxiesByBinding.get(binding);
        if (!proxyInfo) return;

        const propName = getMemberPropertyName(memberPath);
        const entry = propName !== null ? proxyInfo.entries.get(propName) : null;
        if (!entry || entry.kind !== 'literal') return;

        memberPath.replaceWith(types.valueToNode(entry.value));
        stats.restoredProxies += 1;
        changed = true;
      },
    },
  });

  // 安全清理：整体 0 引用时删除代理对象；存在保守保留属性时，仅剔除已全部内联且 0 引用的单个代理属性
  if (changed) {
    traverse(ast, {
      Program(programPath) {
        programPath.scope.crawl();
      },
    });
    for (const [binding, proxyInfo] of proxiesByBinding.entries()) {
      if (proxyInfo.declaratorPath.removed) continue;
      const refreshed = binding.scope.getBinding(binding.identifier.name);
      if (!refreshed) continue;

      if (proxyInfo.allPropertiesPure && refreshed.referencePaths.length === 0) {
        proxyInfo.declaratorPath.remove();
        continue;
      }

      // 收集剩余仍被引用的静态属性键，仅移除确认已无引用的纯净代理属性
      const stillReferencedKeys = new Set();
      let allRemainingStatic = true;
      for (const refPath of refreshed.referencePaths) {
        const memberPath = refPath.parentPath;
        if (!memberPath || !memberPath.isMemberExpression() || memberPath.get('object') !== refPath) {
          allRemainingStatic = false;
          break;
        }
        const propName = getMemberPropertyName(memberPath);
        if (propName === null) {
          allRemainingStatic = false;
          break;
        }
        stillReferencedKeys.add(propName);
      }

      if (!allRemainingStatic) continue;

      for (const [key, propPath] of proxyInfo.propPaths.entries()) {
        if (!stillReferencedKeys.has(key) && !propPath.removed) {
          propPath.remove();
        }
      }

      const initPath = proxyInfo.declaratorPath.get('init');
      if (
        initPath.isObjectExpression()
        && initPath.node.properties.length === 0
        && refreshed.referencePaths.length === 0
      ) {
        proxyInfo.declaratorPath.remove();
      }
    }
  }

  return changed;
}

module.exports = {
  name: 'object-proxies',
  run: runObjectProxiesPass,
};
