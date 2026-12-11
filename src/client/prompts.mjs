// #66 公文快捷写作指令（纯函数，不碰 DOM）。
// 按文稿阶段（new/draft、verify、polish、frozen/archived）、文体（内置五文种与自定义文体）与空稿状态生成，
// 点击只填入输入框并聚焦，不自动发送。核实类仅要求输出问题清单与出处（不改稿）；定稿/归档类仅做提炼总结（不改冻结正文）。

/** 出厂内置五文种（与 src/server/preset-builtin.mjs 的 id 对齐）的空白稿首稿指令。 */
export const PRESET_PROMPTS = {
  'qing-shi': {
    id: 'draft-first-qing-shi',
    label: '起草请示初稿',
    shortLabel: '起草请示',
    desc: '一文一事，含缘由、事项、结语与附注',
    prompt: '请按「请示」规范起草初稿（一文一事，只主送一个上级机关），依次写出文件标题、主送机关、请示缘由、请示事项、请求结语（如「妥否，请批示」）及附注联系人占位。主题与背景：',
  },
  'bao-gao': {
    id: 'draft-first-bao-gao',
    label: '起草报告初稿',
    shortLabel: '起草报告',
    desc: '工作情况、主要问题与下一步打算',
    prompt: '请按「报告」规范起草初稿（不夹带请示事项），依次写出标题、总体情况、主要做法与成效、存在问题及下一步安排，以「特此报告」收束。主题与核心事实：',
  },
  'tong-zhi': {
    id: 'draft-first-tong-zhi',
    label: '起草通知初稿',
    shortLabel: '起草通知',
    desc: '明确事项、对象、时限与报送方式',
    prompt: '请按「通知」规范起草初稿，写明发文缘由、具体事项、责任对象、完成时限、工作要求及报送/联系方式。通知主题与关键信息：',
  },
  han: {
    id: 'draft-first-han',
    label: '起草函件初稿',
    shortLabel: '起草函件',
    desc: '语气平和得体，明确商洽或复函事项',
    prompt: '请按「函」的规范起草初稿（适用于不相隶属机关，语气平和得体），写明发函缘由（如系复函请预留来函标题与字号）、商洽或答复事项及规范结语。事由与诉求：',
  },
  'ji-yao': {
    id: 'draft-first-ji-yao',
    label: '起草纪要初稿',
    shortLabel: '起草纪要',
    desc: '第三人称提炼概况、议定事项与落实',
    prompt: '请按「会议纪要」规范起草初稿（第三人称提炼要点，不写流水账），包含会议概况、议定事项、工作要求（注明责任单位与时限）及出席列席占位。会议要点：',
  },
}

const DEFAULT_DRAFT_EMPTY = [
  {
    id: 'draft-outline',
    label: '拟定一级二级提纲',
    shortLabel: '拟定提纲',
    desc: '先定结构层次，确认后再展开正文',
    prompt: '请先围绕主题拟定一份公文写作提纲，按「一、」「（一）」两级列出标题及每部分核心要点，暂不展开长段正文。主题与要求：',
  },
  {
    id: 'draft-from-sources',
    label: '结合已接入资料拟稿',
    shortLabel: '据料拟稿',
    desc: '优先引用本稿附件与知识库事实数据',
    prompt: '请先检索并结合本稿资料与已接入知识库的相关内容起草初稿，关键数据与依据请注明来源，缺口处用占位提示，不编造事实。本次主题：',
  },
  {
    id: 'draft-points',
    label: '梳理核心观点与要点',
    shortLabel: '列要点',
    desc: '提炼重点结论，理顺公文主线逻辑',
    prompt: '请根据以下素材梳理 3 至 5 条核心观点与逻辑主线，说明每条支撑重点，便于后续正式成稿。现有素材：',
  },
]

const DRAFT_BODY_PROMPTS = [
  {
    id: 'edit-trim',
    label: '精简篇幅',
    shortLabel: '精简篇幅',
    desc: '压缩重复表述，保留事实与硬举措',
    prompt: '请在不删减关键事实、数据和政策要求的前提下精简全文篇幅，合并重复表述并去掉空泛套话，以修改建议提交。',
  },
  {
    id: 'edit-proof',
    label: '校对错别字与序数',
    shortLabel: '校对序数',
    desc: '排查别字、漏字、标点及层次序数',
    prompt: '请逐段校对全文的错别字、漏字多字、病句、标点符号及公文结构层次序数（「一、」「（一）」「1.」「（1）」），以修改建议提交。',
  },
  {
    id: 'edit-polish',
    label: '润色公文语体',
    shortLabel: '润色语体',
    desc: '口语改书面，力求准确简明庄重',
    prompt: '请将正文中偏口语化、松散或修饰过度的句子润色为准确、简明、庄重的规范公文语体，保持原意不变，以修改建议提交。',
  },
  {
    id: 'edit-verify',
    label: '核对事实与出处',
    shortLabel: '核对出处',
    desc: '只列问题清单与依据，不直接改稿',
    prompt: '请逐段核对正文中的事实、数据、时间、单位名称与政策依据，对照资料指出存疑或不一致之处；仅产出问题清单与出处，不要修改正文。',
  },
]

const VERIFY_PROMPTS = [
  {
    id: 'verify-facts',
    label: '逐段核对事实与出处',
    shortLabel: '核对事实',
    desc: '逐项比对来源，仅输出问题清单',
    prompt: '请逐段核对正文中的事实陈述与政策文件引用，逐条标注来源出处及核对结论；仅产出问题清单与出处，不要修改正文。',
  },
  {
    id: 'verify-numbers',
    label: '检查数据前后一致',
    shortLabel: '核对数据',
    desc: '核验金额、比例、时间与口径统一',
    prompt: '请提取全文所有数字、金额、比例、同比环比及时间节点，检查前后口径与加总是否一致；仅列出差异与存疑清单，不要修改正文。',
  },
  {
    id: 'verify-policy',
    label: '排查表述与定性风险',
    shortLabel: '查表述风险',
    desc: '识别绝对化措辞与越权口径',
    prompt: '请排查正文中的绝对化表述、模糊承诺、主送越权或请示报告混用等风险点，说明判断依据；仅产出问题清单，不要修改正文。',
  },
  {
    id: 'verify-format',
    label: '核验标题与序数规范',
    shortLabel: '核验序数',
    desc: '检查层次越级、感叹号与结语格式',
    prompt: '请按 GB/T 9704 规范核验标题结构、层次序数、标点用法及文种结语是否合规；仅列出问题清单及所在段号，不要修改正文。',
  },
]

const POLISH_PROMPTS = [
  {
    id: 'polish-tone',
    label: '润色公文语体',
    shortLabel: '润色语体',
    desc: '增强庄重感与条款逻辑衔接',
    prompt: '请对全文进行公文语体精修，提升庄重感、精准度与段间逻辑衔接，不改动既有事实和数据，以修改建议提交。',
  },
  {
    id: 'polish-concise',
    label: '压减套话空话',
    shortLabel: '压减套话',
    desc: '删去虚词冗余，突出动词与举措',
    prompt: '请清理全文中的空话、套话和重复铺垫，强化主干动作与量化表述，以修改建议提交。',
  },
  {
    id: 'polish-levels',
    label: '统一序数与标点',
    shortLabel: '统一序数',
    desc: '对齐小标题句式与全角标点细节',
    prompt: '请统一各级小标题的句式工整度、结构层次序数及引号顿号等标点细节，以修改建议提交。',
  },
  {
    id: 'polish-ends',
    label: '打磨开头与结语',
    shortLabel: '打磨首尾',
    desc: '开篇开门见山，收束符合文种规范',
    prompt: '请重点优化开篇缘由（更简明切题）与结尾结语（契合文种规范、收束有力），以修改建议提交。',
  },
]

const FROZEN_PROMPTS = [
  {
    id: 'frozen-summary',
    label: '提炼核心要点',
    shortLabel: '提炼要点',
    desc: '仅基于定稿总结，不修改已冻结正文',
    prompt: '本稿已定稿冻结，请不要修改正文。请直接基于定稿内容，提炼 3 至 5 条简洁清晰的核心要点。',
  },
  {
    id: 'frozen-brief',
    label: '生成领导汇报口径',
    shortLabel: '汇报口径',
    desc: '适合口头汇报的 2 分钟简明摘要',
    prompt: '本稿已定稿冻结，请不要修改正文。请将定稿改写为一份 300 字左右、适合口头传达的领导汇报口径，突出关键数据与结论。',
  },
  {
    id: 'frozen-actions',
    label: '梳理待办责任清单',
    shortLabel: '责任清单',
    desc: '按事项、责任主体与时间节点整理',
    prompt: '本稿已定稿冻结，请不要修改正文。请从定稿中梳理出具体落实事项清单，列明事项内容、责任主体与完成时限（文中未写明的标注「原文未注明」）。',
  },
  {
    id: 'frozen-abstract',
    label: '提取文件摘要',
    shortLabel: '文件摘要',
    desc: '用于发文登记、邮件或群发导语',
    prompt: '本稿已定稿冻结，请不要修改正文。请提炼一段 100 字以内的文件摘要，便于发文流转或通知发送时作导语。',
  },
]

function firstDraftPrompt(preset, presetName) {
  const key = String(preset || '').trim()
  if (key && PRESET_PROMPTS[key]) return PRESET_PROMPTS[key]
  const name = String(presetName || '').trim()
  if (name && name !== '空白') {
    return {
      id: 'draft-first-custom',
      label: `起草${name}初稿`,
      shortLabel: `起草${name.slice(0, 4)}`,
      desc: '按当前文体结构与规则生成初稿',
      prompt: `请按「${name}」文体的结构与写作要求起草一份完整初稿（含一级标题「# 标题」与分段正文）。主题与核心信息：`,
    }
  }
  return {
    id: 'draft-first-blank',
    label: '起草公文初稿',
    shortLabel: '起草初稿',
    desc: '输入主题要点，生成规范公文结构',
    prompt: '请按规范公文格式起草一份完整初稿（首行用「# 标题」，正文按空行分段，结构层次清晰）。主题、对象与核心信息：',
  }
}

/**
 * 按文稿阶段、文体与空稿状态返回推荐的公文快捷指令列表。
 * @param {{ stage?: string, preset?: string, presetName?: string, empty?: boolean, surface?: 'greet' | 'bar' }} [opts]
 * @returns {{ id: string, label: string, desc: string, prompt: string }[]}
 */
export function quickPrompts({ stage = 'draft', preset = 'blank', presetName = '', empty = false, surface = 'greet' } = {}) {
  let list
  if (stage === 'frozen' || stage === 'archived') list = FROZEN_PROMPTS
  else if (stage === 'verify') list = VERIFY_PROMPTS
  else if (stage === 'polish') list = POLISH_PROMPTS
  else if (empty) list = [firstDraftPrompt(preset, presetName), ...DEFAULT_DRAFT_EMPTY]
  else list = DRAFT_BODY_PROMPTS
  const compact = surface === 'bar'
  return list.map(item => ({
    id: item.id,
    label: compact ? (item.shortLabel || item.label) : item.label,
    desc: item.desc,
    prompt: item.prompt,
  }))
}

/**
 * 将快捷指令写入输入框文本：为空直接填入，已有草稿则在末尾换行追加而不覆盖，重复点击保持幂等。
 * @param {string} current
 * @param {string} prompt
 * @returns {{ value: string, appended: boolean, changed: boolean }}
 */
export function applyPromptText(current, prompt) {
  const raw = String(current ?? '')
  const next = String(prompt ?? '').trim()
  if (!next) return { value: raw, appended: false, changed: false }
  const trimmed = raw.trim()
  if (!trimmed) return { value: next, appended: false, changed: true }
  if (trimmed === next || trimmed.endsWith(next)) return { value: raw, appended: false, changed: false }
  return { value: `${raw.replace(/\s+$/, '')}\n${next}`, appended: true, changed: true }
}
