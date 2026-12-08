// #57 出厂内置的常见中国公文文体预设（公开化 P1）。
//
// 依据《党政机关公文处理工作条例》（2012）第八条文种定义、第九条公文格式，以及 GB/T 9704—2012《党政机关公文格式》
// 的层次序数与结构口径。只写通用规范，不含任何单位、个人或真实项目信息；没有范文，所以不带 basis。
// 只在稿件仓库第一次建 presets/ 时与「空白」一起写入（同一次「初始化文体预设」提交），
// 之后就是普通预设：可编辑、可删除，删掉不会被再建（见 presets.mjs loadPresetLib）。

/** 各文种共用：GB/T 9704 的层次序数与收束口径。 */
const COMMON_RULES = [
  { id: 'gb-levels', text: '结构层次序数依次用「一、」「（一）」「1.」「（1）」，不越级、不混用', level: 'must', check: 'model' },
  { id: 'gb-no-exclamation', text: '公文正文不用感叹号', level: 'should', check: 'program' },
  { id: 'gb-plain', text: '语言准确、简明、庄重，不用口语、网络用语和夸张修辞', level: 'should', check: 'model' },
]

/** 出厂内置预设（不含「空白」）：id、name 与 skeleton / rules / title_patterns。其余字段用 presetTemplate 的默认值。 */
export const BUILTIN_PRESETS = [
  {
    id: 'qing-shi',
    name: '请示',
    skeleton: [
      { title: '请示缘由', level: 1, note: '开门见山写明为什么请示：依据、背景与必要性' },
      { title: '请示事项', level: 1, note: '具体写明请求批准或指示的事项，可附可行性与初步方案' },
      { title: '结语', level: 1, note: '另起一段，用「妥否，请批示」「当否，请批复」等请求语收束' },
    ],
    rules: [
      { id: 'qs-one-matter', text: '一文一事：一份请示只请示一个事项', level: 'must', check: 'model' },
      { id: 'qs-one-addressee', text: '只主送一个上级机关，不多头请示；不得同时抄送下级机关', level: 'must', check: 'model' },
      { id: 'qs-closing', text: '结语必须是请求语（如「妥否，请批示」「当否，请批复」「以上请示，请予审批」）', level: 'must', check: 'model' },
      { id: 'qs-contact', text: '在附注处注明联系人姓名和联系电话', level: 'should', check: 'model' },
      { id: 'qs-not-report', text: '不得把请示写成报告，也不在请示里夹带报告工作情况的大段内容', level: 'should', check: 'model' },
      ...COMMON_RULES,
    ],
    title_patterns: [
      { text: '关于××××的请示', example: '关于申请××专项经费的请示' },
      { text: '关于××××有关事项的请示', example: '关于调整××工作安排有关事项的请示' },
    ],
  },
  {
    id: 'bao-gao',
    name: '报告',
    skeleton: [
      { title: '基本情况', level: 1, note: '概述工作背景、总体进展与主要数据' },
      { title: '主要做法与成效', level: 1, note: '分条写做了什么、取得了什么结果，数据要有出处' },
      { title: '存在的问题', level: 1, note: '实事求是写不足与原因' },
      { title: '下一步工作安排', level: 1, note: '写明措施、责任与时间节点' },
      { title: '结语', level: 1, note: '用「特此报告」收束' },
    ],
    rules: [
      { id: 'bg-no-request', text: '报告不得夹带请示事项，需要上级批准的事项另行请示', level: 'must', check: 'model' },
      { id: 'bg-facts', text: '情况与数据必须真实准确，不虚报、不夸大', level: 'must', check: 'model' },
      { id: 'bg-closing', text: '结语一般用「特此报告」', level: 'should', check: 'model' },
      { id: 'bg-problems', text: '问题部分不回避、不空泛，与下一步安排一一对应', level: 'should', check: 'model' },
      ...COMMON_RULES,
    ],
    title_patterns: [
      { text: '关于××××情况的报告', example: '关于××项目推进情况的报告' },
      { text: '关于××××工作的报告', example: '关于××年度安全生产工作的报告' },
    ],
  },
  {
    id: 'tong-zhi',
    name: '通知',
    skeleton: [
      { title: '通知缘由', level: 1, note: '写明发文依据与目的，用「现将有关事项通知如下」过渡' },
      { title: '通知事项', level: 1, note: '分条写明任务、时间、地点、对象、方式等具体事项' },
      { title: '执行要求', level: 1, note: '写明组织、落实、报送等要求，必要时附联系人' },
    ],
    rules: [
      { id: 'tz-specific', text: '事项要具体明确：写清做什么、谁来做、何时完成、怎样报送', level: 'must', check: 'model' },
      { id: 'tz-meeting', text: '会议通知写明会议名称、时间、地点、参会人员、议题与报名或回执方式', level: 'should', check: 'model' },
      { id: 'tz-closing', text: '结语可用「特此通知」，事项写完自然收束的也可不加', level: 'should', check: 'model' },
      { id: 'tz-issue', text: '印发、转发类通知正文简短，写明印发（转发）对象与执行要求，被印发文件作为附件', level: 'should', check: 'model' },
      ...COMMON_RULES,
    ],
    title_patterns: [
      { text: '关于××××的通知', example: '关于做好××工作的通知' },
      { text: '关于召开××××会议的通知', example: '关于召开××年度工作会议的通知' },
      { text: '关于印发《××××》的通知', example: '关于印发《××管理办法》的通知' },
    ],
  },
  {
    id: 'han',
    name: '函',
    skeleton: [
      { title: '发函缘由', level: 1, note: '复函先引来函标题与发文字号（如「你单位《关于××的函》（×〔20××〕×号）收悉」）' },
      { title: '商洽或答复事项', level: 1, note: '写明商洽、询问、请求批准或答复的具体内容' },
      { title: '结语', level: 1, note: '用「请予函复」「特此函告」「此复」等收束' },
    ],
    rules: [
      { id: 'han-scope', text: '函用于不相隶属机关之间商洽工作、询问和答复问题、请求批准和答复审批事项', level: 'must', check: 'model' },
      { id: 'han-tone', text: '语气平和得体、开门见山，不用指令性或命令性语言', level: 'should', check: 'model' },
      { id: 'han-reply-ref', text: '复函开头引用来函标题和发文字号', level: 'should', check: 'model' },
      { id: 'han-closing', text: '结语与用途相符：去函用「请予函复」「请研究函复」，告知用「特此函告」，复函用「此复」「特此函复」', level: 'should', check: 'model' },
      ...COMMON_RULES,
    ],
    title_patterns: [
      { text: '关于××××的函', example: '关于商请支持××工作的函' },
      { text: '关于××××的复函', example: '关于××事项的复函' },
    ],
  },
  {
    id: 'ji-yao',
    name: '会议纪要',
    skeleton: [
      { title: '会议概况', level: 1, note: '时间、地点、主持人、出席人员与主要议题' },
      { title: '会议议定事项', level: 1, note: '按议题分条写议定的结论与决定' },
      { title: '工作要求', level: 1, note: '写明责任单位、完成时限与落实要求' },
    ],
    rules: [
      { id: 'jy-essence', text: '纪要记载会议主要情况和议定事项，提炼要点，不写成流水账式的发言记录', level: 'must', check: 'model' },
      { id: 'jy-owner', text: '议定事项写明责任单位和完成时限', level: 'should', check: 'model' },
      { id: 'jy-voice', text: '常用「会议认为」「会议指出」「会议议定」「会议要求」引领各层意思，用第三人称', level: 'should', check: 'model' },
      { id: 'jy-attendees', text: '出席、列席人员名单写在正文之后或会议概况中，不写主送机关', level: 'should', check: 'model' },
      ...COMMON_RULES,
    ],
    title_patterns: [
      { text: '××××会议纪要', example: '××年第×次办公会议纪要' },
      { text: '关于××××的会议纪要', example: '关于研究××工作的会议纪要' },
    ],
  },
]

export const BUILTIN_PRESET_IDS = BUILTIN_PRESETS.map(p => p.id)
