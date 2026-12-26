import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  addJunkDirectories,
  createProject,
  observeArgs,
  RACE_DELAYS,
  runCliAsync,
  sleep,
  startCli,
  SUCCESS_COMMAND,
  verifyArgs,
  verificationItem,
} from './support/evidence-concurrency-fixtures.mjs';

const EXECUTION_ID_PATTERN = /^E[1-9]\d*$/u;

describe('并发取证竞态：执行证据', () => {
  it('无附件并发 verify 在大量历史条目下仍各自取得唯一编号并落盘', async () => {
    const project = createProject();
    try {
      addJunkDirectories(
        project.path('acu/changes/add-login/evidence/executions'),
        12_000,
        'junk-',
      );
      addJunkDirectories(
        project.path('acu/changes/add-login/evidence/attachments'),
        12_000,
        'Junk-',
      );

      const records = [];
      for (const delay of RACE_DELAYS) {
        const firstPromise = runCliAsync(project, verifyArgs());
        await sleep(delay);
        const secondPromise = runCliAsync(project, verifyArgs());
        const [first, second] = await Promise.all([firstPromise, secondPromise]);
        for (const result of [first, second]) {
          assert.equal(
            result.status,
            0,
            `并发 verify 不得因编号冲突丢失真实执行结果（间隔 ${delay}ms）：${result.stdout}${result.stderr}`,
          );
          const payload = JSON.parse(result.stdout);
          assert.equal(payload.ok, true);
          assert.equal(payload.evidence.outcome, 'passed');
          assert.match(payload.evidence.id, EXECUTION_ID_PATTERN);
          records.push(payload.evidence);
        }
      }

      assert.equal(
        new Set(records.map((record) => record.id)).size,
        records.length,
        '所有并发 verify 必须取得互不相同的证据编号',
      );
      for (const record of records) {
        const onDisk = JSON.parse(
          project.read(`acu/changes/add-login/evidence/executions/${record.id}.json`),
        );
        assert.deepEqual(onDisk, record, `${record.id} 的成功执行必须真实落盘且与输出一致`);
      }
      const state = JSON.parse(
        project.run(['verification', '--change', 'add-login', '--json']).stdout,
      );
      assert.equal(state.evidence.length, records.length, '状态必须看到每一份成功执行记录');
    } finally {
      project.cleanup();
    }
  });

  it('并发 verify 与 observe 各用独立前缀，有附件时互不串写', async () => {
    const project = createProject({
      items: [
        verificationItem({ id: 'V1' }),
        verificationItem({ id: 'V2', evidence: '观察证据', command: null }),
      ],
    });
    try {
      project.write('verify-attachment.txt', 'verify bytes');
      project.write('observe-attachment.txt', 'observe bytes');
      const [verified, observed] = await Promise.all([
        runCliAsync(project, verifyArgs(['--attach', 'verify-attachment.txt'])),
        runCliAsync(project, observeArgs('V2', ['--attach', 'observe-attachment.txt'])),
      ]);
      assert.equal(verified.status, 0, `${verified.stdout}${verified.stderr}`);
      assert.equal(observed.status, 0, `${observed.stdout}${observed.stderr}`);
      const execution = JSON.parse(verified.stdout).evidence;
      const observation = JSON.parse(observed.stdout).evidence;
      assert.equal(execution.id, 'E1');
      assert.equal(observation.id, 'O1');
      assert.equal(
        project.read(`acu/changes/add-login/${execution.attachments[0].storedAs}`),
        'verify bytes',
      );
      assert.equal(
        project.read(`acu/changes/add-login/${observation.attachments[0].storedAs}`),
        'observe bytes',
      );
      for (const record of [execution, observation]) {
        const kind = record.id.startsWith('E') ? 'executions' : 'observations';
        const onDisk = JSON.parse(
          project.read(`acu/changes/add-login/evidence/${kind}/${record.id}.json`),
        );
        assert.deepEqual(onDisk, record);
      }
    } finally {
      project.cleanup();
    }
  });

  it('写入失败只清理本次附件并释放自己的预留，历史孤儿预留不受影响', () => {
    const sabotageCommand =
      'node -e "const fs=require(\'fs\');if(!fs.existsSync(\'sabotaged.txt\')){fs.mkdirSync(\'acu/changes/add-login/evidence/executions/E3.json\',{recursive:true});fs.writeFileSync(\'sabotaged.txt\',\'1\')}"';
    const project = createProject({
      items: [verificationItem({ command: sabotageCommand })],
    });
    try {
      project.write('payload.txt', 'only this run');
      project.write('acu/changes/add-login/evidence/attachments/E2/keep.txt', 'other reservation');
      const failed = project.run(verifyArgs(['--attach', 'payload.txt']));
      assert.equal(failed.status, 1, `${failed.stdout}${failed.stderr}`);
      const payload = JSON.parse(failed.stdout);
      assert.equal(payload.code, 'evidence.write-failed');
      assert.equal(
        project.read('acu/changes/add-login/evidence/attachments/E2/keep.txt'),
        'other reservation',
        '不属于本次调用的预留与附件不得被清理',
      );
      assert.equal(
        project.exists('acu/changes/add-login/evidence/attachments/E3/payload.txt'),
        false,
        '失败时必须清理本次新建的附件',
      );

      rmSync(project.path('acu/changes/add-login/evidence/executions/E3.json'), {
        recursive: true,
        force: true,
      });
      const retry = project.run(verifyArgs(['--attach', 'payload.txt']));
      assert.equal(retry.status, 0, `${retry.stdout}${retry.stderr}`);
      const record = JSON.parse(retry.stdout).evidence;
      assert.equal(record.id, 'E3', '失败调用必须释放自己的预留，下次仍可使用该编号');
      assert.equal(
        project.read(`acu/changes/add-login/${record.attachments[0].storedAs}`),
        'only this run',
      );
      assert.equal(
        project.read('acu/changes/add-login/evidence/attachments/E2/keep.txt'),
        'other reservation',
      );
    } finally {
      project.cleanup();
    }
  });

  it('没有预留文件的旧版执行记录仍占用编号，不会被新调用复用或改写', () => {
    const project = createProject();
    try {
      const first = project.run(verifyArgs());
      assert.equal(first.status, 0, `${first.stdout}${first.stderr}`);
      const legacyRecord = JSON.parse(first.stdout).evidence;
      assert.equal(legacyRecord.id, 'E1');
      const legacyFile = 'acu/changes/add-login/evidence/executions/E1.json';
      const legacyContent = project.read(legacyFile);
      // 模拟旧版本留下的证据：只有记录本身，没有新的持久预留文件。
      rmSync(project.path('acu/changes/add-login/evidence/slots'), {
        recursive: true,
        force: true,
      });

      const second = project.run(verifyArgs());
      assert.equal(second.status, 0, `${second.stdout}${second.stderr}`);
      assert.equal(JSON.parse(second.stdout).evidence.id, 'E2', '旧记录必须继续占用自己的编号');
      assert.equal(project.read(legacyFile), legacyContent, '旧记录不得被改写');
    } finally {
      project.cleanup();
    }
  });

  it('崩溃遗留的预留不阻塞后续取证，也不被后续清理误删', async () => {
    const slowCommand =
      'node -e "const fs=require(\'fs\');fs.writeFileSync(\'started.txt\',\'1\');const timer=setInterval(()=>{if(!fs.existsSync(\'alive.flag\')){clearInterval(timer);process.exit(0)}},25)"';
    const project = createProject({
      items: [
        verificationItem({ id: 'V1', command: slowCommand }),
        verificationItem({ id: 'V2', command: SUCCESS_COMMAND }),
      ],
    });
    try {
      project.write('alive.flag', '1');
      const crashed = startCli(project, verifyArgs());
      let started = false;
      for (let attempt = 0; attempt < 400 && !started; attempt += 1) {
        await sleep(25);
        started = project.exists('started.txt');
      }
      assert.equal(started, true, '被中断的 verify 应已进入命令执行阶段');
      crashed.child.kill();
      rmSync(project.path('alive.flag'), { force: true });
      await crashed.done;
      await sleep(200);
      assert.equal(project.exists('acu/changes/add-login/evidence/executions/E1.json'), false);

      const before = project.snapshot();
      const leftover = Object.fromEntries(
        Object.entries(before).filter(([path]) =>
          path.startsWith('acu/changes/add-login/evidence/'),
        ),
      );
      assert.ok(
        Object.keys(leftover).length > 0,
        '崩溃的 verify 应留下尚未提交的独占预留',
      );

      const second = project.run([
        'verify',
        '--change',
        'add-login',
        '--item',
        'V2',
        '--json',
      ]);
      assert.equal(second.status, 0, `${second.stdout}${second.stderr}`);
      const record = JSON.parse(second.stdout).evidence;
      assert.equal(record.id, 'E2', '崩溃遗留的编号不得复用，也不得阻塞后续取证');

      const after = project.snapshot();
      for (const [path, value] of Object.entries(leftover)) {
        assert.equal(after[path], value, `后续清理不得改动崩溃遗留的预留：${path}`);
      }
    } finally {
      project.cleanup();
    }
  });
});
