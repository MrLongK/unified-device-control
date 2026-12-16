/**
 * 写入证据门禁（S6 前置）：只有 status='verified' 的型号才允许出现写入路径。
 * 当前所有真实型号均为 missing —— 缺少协议文档/抓包时禁止发送任何写入或探测性命令。
 */
export type EvidenceStatus = 'missing' | 'intake' | 'verified'

export interface ProtocolEvidenceRecord {
  modelId: string
  status: EvidenceStatus
  /** 协议来源（官方文档/抓包文件/厂商工具版本），缺省为空 */
  sources: string[]
  /** 解析测试向量是否已提交 */
  vectors: string[]
  note: string
}

export const PROTOCOL_EVIDENCE: ProtocolEvidenceRecord[] = [
  {
    modelId: 'atk.mouse-liekong-z1',
    status: 'missing',
    sources: [],
    vectors: [],
    note: '用户已确认样机为 ATK 烈空 Z1（2026-12-16），但尚无官方文档或可审计抓包；写入路径保持关闭',
  },
  {
    modelId: 'atk.aero-rs7-rgb',
    status: 'missing',
    sources: [],
    vectors: [],
    note: '样机型号待负责人确认；无协议证据',
  },
  {
    modelId: 'atk.horizon',
    status: 'missing',
    sources: [],
    vectors: [],
    note: '设备类别与能力未验证；无协议证据',
  },
]

export function evidenceFor(modelId: string): ProtocolEvidenceRecord | undefined {
  return PROTOCOL_EVIDENCE.find((record) => record.modelId === modelId)
}

export function isWriteAllowed(modelId: string | undefined): boolean {
  if (!modelId) return false
  return evidenceFor(modelId)?.status === 'verified'
}
