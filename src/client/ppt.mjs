// #26 第 8 期：派生 PPT 的页面侧纯函数。模型调用只能在页面（ctx.host.models.respond，一次性非流式，100 秒超时）；
// 解析、事实回溯、规则检查与落盘都在服务端 ppt.save（页面只把每块的模型原文交回去）。
import { extractRewrite, respondInput, withTimeout, REWRITE_TIMEOUT_MS } from './rewrite.mjs'
import { isEffortRejection } from './reasoning.mjs'
import { untilAborted, isAborted, PptAborted } from './pptprogress.mjs'

export const CHECK_LABEL = { pass: '符合', fail: '不符合', manual: '需人工对照' }
export const FIELD_LABEL = { title: '标题（整页删去）', bullet: '要点', notes: '讲稿', overflow: '起（超出页数上限）' }

/**
 * 逐块调模型：chunks 来自 ppt.prepare。返回每块的原文（顺序同 chunks）。任何一块失败整次失败（抛中文错误），不交半份逐页稿。
 * 思考强度被拒时去掉强度重试一次（与换模型重写同口径）。
 */
export async function runOutline({ respond, modelId, chunks, effort = '', timeoutMs = REWRITE_TIMEOUT_MS, onProgress, signal }) {
  const outputs = []
  for (const [i, c] of chunks.entries()) {
    // #36 中断：后面的块不再请求；已发出的那一块不再等（untilAborted 立即以 PptAborted 失败，迟到结果丢弃）。
    if (signal?.aborted) throw new PptAborted()
    onProgress?.(i + 1, chunks.length)
    const call = e => (signal ? untilAborted(respond(respondInput(modelId, c.prompt, e)), signal, timeoutMs) : withTimeout(respond(respondInput(modelId, c.prompt, e)), timeoutMs))
    let res
    try { res = await call(effort) } catch (e) {
      if (isAborted(e)) throw e
      if (!effort || !isEffortRejection(e) || /超时/.test(String(e?.message))) throw new Error(`第 ${i + 1}/${chunks.length} 块：${String(e?.message || e).replace(/^Error:\s*/, '')}`)
      res = await call('')
    }
    const got = extractRewrite(res)
    if (got.error) throw new Error(`第 ${i + 1}/${chunks.length} 块：${got.error}`)
    outputs.push(got.text)
  }
  return outputs
}

/** 结果条一行：几页、删去几处正文外事实、规则检查几条符合 / 不符合 / 需人工对照。 */
export function pptSummary(res) {
  const n = k => res.checks.filter(c => c.status === k).length
  // 超出页数上限那条（field=overflow）不是「正文外事实」，单独说。
  const over = res.removed.find(r => r.field === 'overflow')
  const facts = res.removed.filter(r => r.field !== 'overflow').length
  return {
    head: `逐页稿 ${res.pages.length} 页${over ? `（${over.reason}）` : ''}`,
    facts: facts ? `删去 ${facts} 处正文里没有的数字或专名` : '每页的数字与专名都能在定稿里找到',
    rules: `PPT 规则：${n('pass')} 条符合，${n('fail')} 条不符合，${n('manual')} 条需人工对照${res.rules_from ? `（文体 ${res.rules_from}）` : '（本文体没写 ppt_rules，只跑内置两条）'}`,
    level: n('fail') || res.removed.length ? 'warn' : 'success',
  }
}

/** 一页的事实出处：「3.2万人次（第 4 段）、市体育发展中心（第 1 段）」。 */
export const factsLine = p => (p.facts || []).map(f => `${f.text}（${f.para > 0 ? `第 ${f.para} 段` : '标题'}）`).join('、')

/** 交给 PPT Master 的一句话（复制到剪贴板）：逐页稿的绝对路径与用法。 */
export const handoffText = paths => `请用 PPT Master 按这份逐页稿生成 PPTX（只用稿里的内容，不要新增事实）：${paths.md}`
