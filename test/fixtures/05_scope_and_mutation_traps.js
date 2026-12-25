// 脱敏混淆靶场 05：刻意混入 B1~B4 全部语义陷阱的混合样本
// 用于验证反混淆器“动该动的（安全部分），留不该动的（危险边界）”，且运行结果 100% 等价
function evaluateTraps(flag, items) {
  // 陷阱 B1-a：条件分支内的 var 初始化；flag=false 时 mode 必须为 undefined
  if (flag) {
    var mode = "active";
  }

  // 陷阱 B1-b：提升读取早于初始化，beforeInit 必须为 undefined
  var beforeInit = hoistedStr;
  var hoistedStr = "ready";

  // 陷阱 B2：for-switch 的 case 中间存在条件 continue，展平后移除外层 for 会产生 SyntaxError
  var acc = [];
  for (var seq = [0, 1, 2], idx = 0; true;) {
    switch (seq[idx++]) {
      case 0:
        if (!flag) continue;
        acc["push"]("step0");
        continue;
      case 1:
        acc["push"](mode === undefined ? "unset" : mode);
        continue;
      case 2:
        acc["push"](items["join"]("-"));
        break;
    }
    break;
  }

  // 陷阱 B3-a：局部纯函数依赖 Array.prototype.reverse() 的原地变异副作用
  function reverseInPlace(s) {
    var arr = s.split("");
    arr.reverse();
    return arr.join("");
  }
  var reversed = reverseInPlace("cba");

  // 陷阱 B3-b：局部遮蔽 NaN / Infinity 与 -0 语义
  function specialNums() {
    var NaN = 999;
    var Infinity = 888;
    return [Number.isNaN(0 / 0), (1 / 0) > 1e308, Object.is(-0, -0), NaN + Infinity];
  }

  // 陷阱 B4-a：死分支内的 var 声明提升，不可因删除分支而引发 ReferenceError
  if (false) {
    var deadHoisted = "unused";
  }

  // 陷阱 B4-b：链表游标循环重绑定，不可被别名/常量替换破坏
  function walkChain(head) {
    var vals = [];
    for (let cursor = head; cursor; cursor = cursor.next) {
      vals.push(cursor.v);
    }
    return vals.join(">");
  }
  var chain = walkChain({ v: "n1", next: { v: "n2", next: null } });

  return {
    mode: mode === undefined ? null : mode,
    beforeInit: beforeInit === undefined ? null : beforeInit,
    hoistedStr: hoistedStr,
    trace: acc.join("|"),
    reversed: reversed,
    nums: specialNums(),
    deadHoistedType: typeof deadHoisted,
    chain: chain,
  };
}
