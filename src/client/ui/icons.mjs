// #13 内联 SVG 图标（不引图标库）。全部是静态常量，只经 innerHTML 写入，不拼接任何用户数据。
const S = body => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`

export const ICONS = {
  plus: S('<path d="M12 5v14M5 12h14"/>'),
  image: S('<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m5 17 4.5-4 3 2.5 3.5-3.5 3.5 4"/>'),
  download: S('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>'),
  upload: S('<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>'),
  save: S('<path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4Z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>'),
  history: S('<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4v4h4"/><path d="M12 8v4.5l3 1.8"/>'),
  panel: S('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M14.5 4.5v15"/>'),
  // #66 左栏折叠 / 专注写作模式
  sidebar: S('<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M9.5 4.5v15"/>'),
  focus: S('<path d="M4.5 9V5.5a1 1 0 0 1 1-1H9M15 4.5h3.5a1 1 0 0 1 1 1V9M19.5 15v3.5a1 1 0 0 1-1 1H15M9 19.5H5.5a1 1 0 0 1-1-1V15"/>'),
  unfocus: S('<path d="M9 4.5V8a1 1 0 0 1-1 1H4.5M15 4.5V8a1 1 0 0 0 1 1h3.5M15 19.5V16a1 1 0 0 1 1-1h3.5M9 19.5V16a1 1 0 0 0-1-1H4.5"/>'),
  close: S('<path d="M6 6l12 12M18 6 6 18"/>'),
  check: S('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  up: S('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  stop: S('<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/>'),
  chev: S('<path d="m9 6 6 6-6 6"/>'),
  chat: S('<path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H10l-4 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"/>'),
  diff: S('<path d="M8 4v8M4 8h8M13 18h7"/><path d="M15.5 4 8.5 20" opacity=".55"/>'),
  // #54 删除稿件（左栏 / 归档行尾）
  trash: S('<path d="M4 7h16"/><path d="M9.5 7V4.5h5V7"/><path d="M6 7l1 12.5h10L18 7"/><path d="M10 11v5"/><path d="M14 11v5"/>'),
  // #28 改标题
  pen: S('<path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>'),
  doc: S('<path d="M6.5 3.5h7l4 4V20a.5.5 0 0 1-.5.5H7a.5.5 0 0 1-.5-.5V3.5Z"/><path d="M13.5 3.5v4h4"/>'),
  folder: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.6l2 2h8.4A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11Z" fill="currentColor"/></svg>',
  search: S('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'),
  // #39 工具条「设置」；#46 画成真正的齿轮：本体半径 7.4 的圆上 8 个梯形齿（齿顶半径 10）+ 中心孔，不再是「圆 + 放射线」的太阳样。
  gear: S('<path d="M10.21 4.82L10.61 2.1L13.39 2.1L13.79 4.82A7.4 7.4 0 0 1 15.81 5.66L18.02 4.01L19.99 5.98L18.34 8.19A7.4 7.4 0 0 1 19.18 10.21L21.9 10.61L21.9 13.39L19.18 13.79A7.4 7.4 0 0 1 18.34 15.81L19.99 18.02L18.02 19.99L15.81 18.34A7.4 7.4 0 0 1 13.79 19.18L13.39 21.9L10.61 21.9L10.21 19.18A7.4 7.4 0 0 1 8.19 18.34L5.98 19.99L4.01 18.02L5.66 15.81A7.4 7.4 0 0 1 4.82 13.79L2.1 13.39L2.1 10.61L4.82 10.21A7.4 7.4 0 0 1 5.66 8.19L4.01 5.98L5.98 4.01L8.19 5.66A7.4 7.4 0 0 1 10.21 4.82Z"/><circle cx="12" cy="12" r="3"/>'),
  spark: S('<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>'),
}
