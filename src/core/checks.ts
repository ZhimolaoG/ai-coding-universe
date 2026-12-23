/**
 * 自动检查的键与已配置命令的形状。
 * 独立成不依赖任何第三方库的模块，供配置解析与审核报告校验共用同一份枚举。
 */

export const CHECK_KEYS = ['test', 'typecheck', 'lint', 'build'] as const;
export type CheckKey = (typeof CHECK_KEYS)[number];

/** acu/config.yaml 中一条已配置的检查命令。 */
export interface ConfiguredCheck {
  readonly key: CheckKey;
  readonly command: string;
}
