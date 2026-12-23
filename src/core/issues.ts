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

/** 构造一条校验问题；省略的可选字段不会被写成 `undefined` 属性。 */
export function makeIssue(input: ValidationIssue): ValidationIssue {
  return {
    code: input.code,
    file: input.file,
    message: input.message,
    ...(input.line === undefined ? {} : { line: input.line }),
    ...(input.changeId === undefined ? {} : { changeId: input.changeId }),
  };
}
