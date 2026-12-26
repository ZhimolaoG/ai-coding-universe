import { createHash, randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  attachmentFileName,
  EVIDENCE_RECORD_VERSION,
  evidenceRootDirectory,
  executionsDirectory,
  observationsDirectory,
  readExecutionRecords,
  readObservationRecords,
  writeExecutionRecord,
  writeObservationRecord,
  type EvidenceAttachment,
  type ExecutionRecord,
  type ObservationObserver,
  type ObservationRecord,
  type PendingAttachment,
} from './evidence.js';
import type { ValidationIssue } from './issues.js';

/** 一次取证占用的稳定编号、附件目录与持久预留文件。 */
export interface EvidenceSlot {
  readonly id: string;
  readonly prefix: 'E' | 'O';
  readonly attachmentDirectory: string;
  /** 以独占创建写入的编号预留；成功提交后保留，失败时只释放本次调用自己的。 */
  readonly reservationFile: string;
  readonly reservationToken: string;
}

function attachmentsRoot(cwd: string, changeId: string): string {
  return join(evidenceRootDirectory(cwd, changeId), 'attachments');
}

function reservationsRoot(cwd: string, changeId: string): string {
  return join(evidenceRootDirectory(cwd, changeId), 'slots');
}

/**
 * 记录文件、附件目录与持久预留中已经出现过的最大编号。
 * 旧版本留下的附件目录（没有预留文件）也计入占用，保证历史编号不被复用。
 */
function maximumExistingNumber(cwd: string, changeId: string, prefix: 'E' | 'O'): number {
  let maximum = 0;
  const recordDirectory = prefix === 'E'
    ? executionsDirectory(cwd, changeId)
    : observationsDirectory(cwd, changeId);
  const recordPattern = new RegExp(`^${prefix}([1-9]\\d*)\\.json$`, 'u');
  try {
    for (const entry of readdirSync(recordDirectory, { withFileTypes: true })) {
      const match = recordPattern.exec(entry.name);
      if (match?.[1] !== undefined) {
        maximum = Math.max(maximum, Number.parseInt(match[1], 10));
      }
    }
  } catch {
    // 目录尚不存在：从 1 开始。
  }
  const attachmentPattern = new RegExp(`^${prefix}([1-9]\\d*)$`, 'u');
  try {
    for (const entry of readdirSync(attachmentsRoot(cwd, changeId))) {
      const match = attachmentPattern.exec(entry);
      if (match?.[1] !== undefined) {
        maximum = Math.max(maximum, Number.parseInt(match[1], 10));
      }
    }
  } catch {
    // 附件根目录尚不存在。
  }
  const reservationPattern = new RegExp(`^${prefix}([1-9]\\d*)$`, 'u');
  try {
    for (const entry of readdirSync(reservationsRoot(cwd, changeId))) {
      const match = reservationPattern.exec(entry);
      if (match?.[1] !== undefined) {
        maximum = Math.max(maximum, Number.parseInt(match[1], 10));
      }
    }
  } catch {
    // 预留目录尚不存在。
  }
  return maximum;
}

/**
 * 原子预留一个证据编号：用独占创建写入该编号专属的持久预留文件。
 * 两个并发调用即使同时读到相同的最大编号，也只有一个能写入成功，另一个拿到下一个编号。
 * 成功提交后预留文件保留，因此即使没有任何附件，编号也不会被后续调用复用。
 * 崩溃遗留的预留只占用旧编号，后续调用继续向上选择，不会被永久阻塞。
 */
export function reserveEvidenceSlot(
  cwd: string,
  changeId: string,
  prefix: 'E' | 'O',
): EvidenceSlot {
  const root = attachmentsRoot(cwd, changeId);
  const reservations = reservationsRoot(cwd, changeId);
  mkdirSync(reservations, { recursive: true });
  let number = maximumExistingNumber(cwd, changeId, prefix) + 1;
  for (let attempt = 0; attempt < 100_000; attempt += 1) {
    const id = `${prefix}${number}`;
    const reservationFile = join(reservations, id);
    const reservationToken = randomUUID();
    try {
      writeFileSync(
        reservationFile,
        `${JSON.stringify({
          version: 1,
          id,
          prefix,
          token: reservationToken,
          pid: process.pid,
          createdAt: new Date().toISOString(),
        })}\n`,
        { flag: 'wx' },
      );
      return {
        id,
        prefix,
        attachmentDirectory: join(root, id),
        reservationFile,
        reservationToken,
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        number += 1;
        continue;
      }
      throw error;
    }
  }
  throw new Error('无法预留证据编号');
}

/** 只删除本次调用创建、并且仍然存在的附件文件；绝不动其它文件。 */
export function removeCreatedFiles(paths: readonly string[]): void {
  for (const path of [...paths].reverse()) {
    try {
      unlinkSync(path);
    } catch {
      // 文件可能已经被外部删除；清理不覆盖真实错误。
    }
  }
}

/**
 * 失败时释放本次调用自己的预留：只删除令牌匹配的预留文件，并且只移除仍为空的
 * 本次附件目录（非递归；里面还有任何文件就保持原样）。
 */
export function releaseEvidenceSlot(slot: EvidenceSlot | null): void {
  if (slot === null) {
    return;
  }
  try {
    const reservation = JSON.parse(readFileSync(slot.reservationFile, 'utf8')) as {
      token?: unknown;
    };
    if (reservation.token === slot.reservationToken) {
      unlinkSync(slot.reservationFile);
    }
  } catch {
    // 预留已不存在或无法确认属于本次调用：保持原样，绝不误删他者预留。
  }
  try {
    rmdirSync(slot.attachmentDirectory);
    // 附件根目录只有在完全为空时才删除，避免无附件时留下空目录。
    try {
      rmdirSync(dirname(slot.attachmentDirectory));
    } catch {
      // 还有其它附件/预留目录：保持原样。
    }
  } catch {
    // 非空或已被移除：不属于本次调用的内容必须留着。
  }
}

/** 读取 verify/observe 共用的附件输入：只接受可读取的普通文件。 */
export function readPendingAttachments(
  cwd: string,
  paths: readonly string[],
): { readonly ok: true; readonly attachments: PendingAttachment[] } | { readonly ok: false; readonly path: string } {
  const attachments: PendingAttachment[] = [];
  for (const attachPath of paths) {
    const absolutePath = resolve(cwd, attachPath);
    try {
      if (!existsSync(absolutePath) || !statSync(absolutePath).isFile()) {
        throw new Error('not a file');
      }
      attachments.push({
        name: attachmentFileName(absolutePath),
        content: readFileSync(absolutePath),
      });
    } catch {
      return { ok: false, path: attachPath };
    }
  }
  return { ok: true, attachments };
}

/** verify 与 observe 共用的预检：两类证据记录目录里的任何非法记录都必须先报告。 */
export function readAllEvidenceIssues(cwd: string, changeId: string): readonly ValidationIssue[] {
  return [
    ...readExecutionRecords(cwd, changeId).issues,
    ...readObservationRecords(cwd, changeId).issues,
  ];
}

function storedAttachmentCandidates(original: string, index: number): string[] {
  const name = original;
  const candidates = [name, `${index + 1}-${name}`];
  for (let suffix = 2; suffix < 10_000; suffix += 1) {
    candidates.push(`${index + 1}-${suffix}-${name}`);
  }
  return candidates;
}

/**
 * 把附件写入本次预留的目录，名称按大小写不敏感方式唯一，并使用独占创建。
 * 任何失败都只清理本次已经创建的文件，绝不覆盖或删除既有附件。
 */
export function storeEvidenceAttachments(
  slot: EvidenceSlot,
  attachments: readonly PendingAttachment[],
): { readonly stored: EvidenceAttachment[]; readonly created: string[] } {
  const stored: EvidenceAttachment[] = [];
  const created: string[] = [];
  if (attachments.length === 0) {
    return { stored, created };
  }
  const usedNames = new Set<string>();
  let existingNames: Set<string>;
  try {
    existingNames = new Set(readdirSync(slot.attachmentDirectory).map((name) => name.toLowerCase()));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
    mkdirSync(slot.attachmentDirectory, { recursive: true });
    existingNames = new Set<string>();
  }
  try {
    for (const [index, attachment] of attachments.entries()) {
      let storedName: string | null = null;
      for (const candidate of storedAttachmentCandidates(attachment.name, index)) {
        const lower = candidate.toLowerCase();
        if (usedNames.has(lower) || existingNames.has(lower)) {
          continue;
        }
        const target = join(slot.attachmentDirectory, candidate);
        try {
          writeFileSync(target, attachment.content, { flag: 'wx' });
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'EEXIST') {
            existingNames.add(lower);
            continue;
          }
          throw error;
        }
        created.push(target);
        usedNames.add(lower);
        existingNames.add(lower);
        storedName = candidate;
        break;
      }
      if (storedName === null) {
        throw new Error('无法为附件分配唯一存储名');
      }
      stored.push({
        name: attachment.name,
        storedAs: `evidence/attachments/${slot.id}/${storedName}`,
        bytes: attachment.content.length,
        sha256: createHash('sha256').update(attachment.content).digest('hex'),
      });
    }
    return { stored, created };
  } catch (error) {
    removeCreatedFiles(created);
    throw error;
  }
}

export interface ExecutionEvidenceInput {
  readonly verificationItem: string;
  readonly command: string;
  readonly workingDirectory: string;
  readonly exitCode: number | null;
  readonly signal: string | null;
  readonly outcome: 'passed' | 'failed';
  readonly startedAt: string;
  readonly endedAt: string;
  readonly failureReason: string | null;
  readonly inputFingerprint: string;
  readonly inputFingerprintVersion: number;
  readonly attachments: readonly PendingAttachment[];
}

/**
 * 在已预留的编号上写入一份执行记录。附件与记录都使用独占创建；
 * 成功时保留持久预留，失败时只清理本次新建的附件并释放自己的预留与仍为空的附件目录。
 */
export function commitExecutionEvidence(
  cwd: string,
  changeId: string,
  slot: EvidenceSlot,
  input: ExecutionEvidenceInput,
): ExecutionRecord {
  const created: string[] = [];
  try {
    const { stored, created: attachmentFiles } = storeEvidenceAttachments(
      slot,
      input.attachments,
    );
    created.push(...attachmentFiles);
    const record: ExecutionRecord = {
      version: EVIDENCE_RECORD_VERSION,
      id: slot.id,
      kind: 'execution-record',
      verificationItem: input.verificationItem,
      command: input.command,
      workingDirectory: input.workingDirectory,
      exitCode: input.exitCode,
      signal: input.signal,
      outcome: input.outcome,
      startedAt: input.startedAt,
      endedAt: input.endedAt,
      inputFingerprint: input.inputFingerprint,
      inputFingerprintVersion: input.inputFingerprintVersion,
      attachments: stored,
      failureReason: input.failureReason,
    };
    writeExecutionRecord(cwd, changeId, record);
    return record;
  } catch (error) {
    removeCreatedFiles(created);
    releaseEvidenceSlot(slot);
    throw error;
  }
}

export interface ObservationEvidenceInput {
  readonly verificationItem: string;
  readonly observer: ObservationObserver;
  readonly operation: string;
  readonly outcome: 'passed' | 'failed';
  readonly observedAt: string;
  readonly recordedAt: string;
  readonly userConfirmed: boolean;
  readonly confirmedAt: string | null;
  readonly inputFingerprint: string;
  readonly inputFingerprintVersion: number;
  readonly attachments: readonly PendingAttachment[];
}

/** 在已预留的编号上写入一份观察记录；与执行记录共用同一附件与清理流程。 */
export function commitObservationEvidence(
  cwd: string,
  changeId: string,
  slot: EvidenceSlot,
  input: ObservationEvidenceInput,
): ObservationRecord {
  const created: string[] = [];
  try {
    const { stored, created: attachmentFiles } = storeEvidenceAttachments(
      slot,
      input.attachments,
    );
    created.push(...attachmentFiles);
    const record: ObservationRecord = {
      version: EVIDENCE_RECORD_VERSION,
      id: slot.id,
      kind: 'observation-evidence',
      verificationItem: input.verificationItem,
      observer: input.observer,
      operation: input.operation,
      outcome: input.outcome,
      observedAt: input.observedAt,
      recordedAt: input.recordedAt,
      userConfirmed: input.userConfirmed,
      confirmedAt: input.confirmedAt,
      inputFingerprint: input.inputFingerprint,
      inputFingerprintVersion: input.inputFingerprintVersion,
      attachments: stored,
    };
    writeObservationRecord(cwd, changeId, record);
    return record;
  } catch (error) {
    removeCreatedFiles(created);
    releaseEvidenceSlot(slot);
    throw error;
  }
}
