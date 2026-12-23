/**
 * 小写 kebab-case 标识规则：仅小写字母、数字与单个连字符，最长 64 个字符。
 * 变更 ID 与能力目录名本来是同一条领域规则，共用这一份实现。
 */
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
export const MAX_SLUG_LENGTH = 64;

export function isValidSlug(value: string): boolean {
  return value.length > 0 && value.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(value);
}
