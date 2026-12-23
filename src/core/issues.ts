/**
 * 一条可定位的校验问题：稳定错误码、文件相对路径、可得时的行号与中文说明。
 * 属于某个活跃变更的问题还会带上变更 ID（design 5.1）。
 */
export interface ValidationIssue {
  readonly code: string;
  readonly file: string;
  readonly line?: number;
  readonly message: string;
  readonly changeId?: string;
}
