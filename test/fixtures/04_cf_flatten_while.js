// 脱敏混淆靶场 04：状态机令牌打包器
// 叠加技法：OB 经典 while(true) + "3|1|0|2".split("|") 字符串派发控制流平坦化 + 静态死分支
function packStateToken(user, nonce) {
  var _seq = "3|1|0|2".split("|");
  var _idx = 0;
  var head, body, tag, result;

  while (true) {
    switch (_seq[_idx++]) {
      case "0":
        if (false) {
          body = "NEVER_RUN";
        } else {
          body = String(nonce) + ":" + head["length"];
        }
        continue;
      case "1":
        if (1 + 1 === 2) {
          tag = head["toUpperCase"]()["slice"](0, 4);
        } else {
          tag = "DEAD";
        }
        continue;
      case "2":
        result = tag + "#" + body + "#" + head;
        continue;
      case "3":
        head = String(user || "guest")["trim"]();
        continue;
    }
    break;
  }

  return result;
}
