// 脱敏混淆靶场 03：URL Query 解析与字典序规范化
// 叠加技法：for-switch 数组派发控制流平坦化 + 乱序 var 声明 + 局部反转字符串解码器 + 数组拼接
function normalizeQuery(queryStr) {
  function rev(s) {
    return s.split("").reverse().join("");
  }

  for (var order = [3, 1, 0, 2, 4], pc = 0; true;) {
    switch (order[pc++]) {
      case 0:
        for (var i = 0; i < pairs["length"]; i++) {
          if (!pairs[i]) continue;
          var idx = pairs[i][rev("fOxedni")]("=");
          var k = idx >= 0 ? pairs[i]["slice"](0, idx) : pairs[i];
          var v = idx >= 0 ? pairs[i]["slice"](idx + 1) : "";
          entries["push"]([k, v]);
        }
        continue;
      case 1:
        var pairs = cleaned ? cleaned[rev("tilps")]("&") : [];
        var entries = [];
        continue;
      case 2:
        entries["sort"](function (a, b) {
          return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0;
        });
        continue;
      case 3:
        var s = String(queryStr || "");
        var cleaned = s["charAt"](0) === "?" ? s["slice"](1) : s;
        continue;
      case 4:
        var parts = [];
        for (var j = 0; j < entries["length"]; j++) {
          parts["push"](entries[j][0] + "=" + entries[j][1]);
        }
        return parts[[ "jo", "in" ].join("")]("&");
    }
  }
}
