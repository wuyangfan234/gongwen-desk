// #48 子节点过滤：null / undefined / false 不成为节点。
// 原生 Element.replaceChildren / append 不过滤这些值，会把 null 转成文字节点「null」显示出来
// （#48 实测：文体预设单页「文件：」行下、换模型重写面板「开始重写」行下）。
// 判据与页面 h()（index.mjs）的子节点过滤逐字同口径（h() 本身不动），条件渲染写 `cond ? h(...) : null` 时两条路都安全。

/** 可以成为子节点的值：去掉 null / undefined / false（空串与 0 照旧保留，与 h() 一致）。 */
export const keepChild = c => c !== null && c !== undefined && c !== false

/**
 * 替换 el 的全部子节点；先过滤 null / undefined / false，数组展开一层（同 h() 的 children.flat()）。
 * 凡是参数里可能出现条件渲染（`cond ? x : null`、可能返回 null 的函数）的地方，用它代替原生 replaceChildren。
 */
export function fill(el, ...kids) {
  el.replaceChildren(...kids.flat().filter(keepChild))
  return el
}
