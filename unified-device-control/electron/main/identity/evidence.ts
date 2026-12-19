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
    status: 'intake',
    sources: [
      'E1 静态协议定义（ATK HUB 3.2.35）：resources/main/app.asar!static/filter-ede1uxOO.js（Report ID 8 / 16 字节帧 / 校验 85-sum / 命令枚举 Pe / Re.ReportRate / tt EEPROM 配置块）',
      'E2 抓包：v6/v8/v9-hub2.pcapng 的 GetMouseCIDMID / GetMouseVersion / GetWirelessMouseOnline 查询帧与 v6 响应（仅查询，未捕获配置写入样本）',
      '实机只读探测（2026-12-16）：COMPX 接口 0xFF02/usage 2 响应 GetWirelessMouseOnline（mouseStatus=0 离线/休眠，rfId=3c 92 22）；GetDongleVersion 返回 Fail；EEPROM 查询超时',
    ],
    vectors: ['tests/compx-mouse-protocol.test.ts（抓包/静态固定向量 13 项）'],
    note: '协议编解码与适配器已实现并单测通过；E3 读取对照/E4 写入回读重连验证未完成（鼠标当前休眠/离线，EEPROM 无响应）；writeAllowed 保持 false',
  },
  {
    modelId: 'atk.aero-rs7-rgb',
    status: 'verified',
    sources: [
      'E1 静态协议定义（ATK HUB 3.2.35）：resources/main/app.asar!static/useDevice-DfJPRhcq.js（PK 灯光类 / zK 回报率类）',
      'E2 抓包：v8/v9-hub2.pcapng 键盘中断 OUT 0x03 报告与 GET 回读（docs/s6-evidence/keyboard-hid-lighting-protocol.md）',
      'E3/E4 本产品实测（2026-12-19，S6-R1）：RS7 回报率 1000→2000Hz 写入、回读、关闭重开接口重读、恢复 1000Hz 并回读；见同文档“本产品 E3/E4 记录”',
    ],
    vectors: ['tests/rs7-keyboard-protocol.test.ts（E1/E2 固定向量 10 项）', 'tests/keyboard-control.test.ts（服务门禁与回读事务伪传输测试）'],
    note: '仅 keyboard.polling_rate 经 E3+E4 验证；灯光协议已解出但 effect 名称/量纲未确认，不做写入；未做断电重连（onboard_saved 未验证）',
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
