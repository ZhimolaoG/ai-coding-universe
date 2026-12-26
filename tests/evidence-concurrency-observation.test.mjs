import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  addJunkDirectories,
  addSourceFiles,
  createProject,
  OBSERVE_RACE_DELAYS,
  observeArgs,
  runCliAsync,
  sleep,
  verificationItem,
} from './support/evidence-concurrency-fixtures.mjs';

const OBSERVATION_ID_PATTERN = /^O[1-9]\d*$/u;

describe('并发取证竞态：观察证据', () => {
  it('无附件并发 observe 在大量历史条目下仍各自取得唯一编号并落盘', async () => {
    const project = createProject({
      items: [verificationItem({ id: 'V1', evidence: '观察证据', command: null })],
    });
    try {
      addJunkDirectories(
        project.path('acu/changes/add-login/evidence/observations'),
        12_000,
        'junk-',
      );
      addJunkDirectories(
        project.path('acu/changes/add-login/evidence/attachments'),
        12_000,
        'Junk-',
      );
      addSourceFiles(project, 2_000);

      const records = [];
      for (const delay of OBSERVE_RACE_DELAYS) {
        const firstPromise = runCliAsync(project, observeArgs('V1'));
        await sleep(delay);
        const secondPromise = runCliAsync(project, observeArgs('V1'));
        const [first, second] = await Promise.all([firstPromise, secondPromise]);
        for (const result of [first, second]) {
          assert.equal(
            result.status,
            0,
            `并发 observe 不得因编号冲突丢失真实观察结果（间隔 ${delay}ms）：${result.stdout}${result.stderr}`,
          );
          const payload = JSON.parse(result.stdout);
          assert.equal(payload.ok, true);
          assert.match(payload.evidence.id, OBSERVATION_ID_PATTERN);
          records.push(payload.evidence);
        }
      }

      assert.equal(
        new Set(records.map((record) => record.id)).size,
        records.length,
        '所有并发 observe 必须取得互不相同的证据编号',
      );
      for (const record of records) {
        const onDisk = JSON.parse(
          project.read(`acu/changes/add-login/evidence/observations/${record.id}.json`),
        );
        assert.deepEqual(onDisk, record, `${record.id} 的成功观察必须真实落盘且与输出一致`);
      }
    } finally {
      project.cleanup();
    }
  });
});
