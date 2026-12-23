/** CLI 的输出端口；测试或嵌入方可以替换，产品入口写入标准输出与标准错误。 */
export interface CliIo {
  readonly out: (text: string) => void;
  readonly err: (text: string) => void;
}
