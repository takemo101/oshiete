import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureBase, serverFile } from '../../src/server/files';
import { writeServerInfo } from '../../src/server/server-info';
import { stopServer } from '../../src/server/serverctl';
import { rmTmp, tmpDir } from '../support/tmp';

let root: string;
beforeEach(() => {
  root = tmpDir('oshiete-ctl-');
  ensureBase(root);
  writeServerInfo(root, { pid: 424242, port: 20000, token: 't', root, startedAt: 'now' });
});
afterEach(() => {
  vi.restoreAllMocks();
  rmTmp(root);
});

const killFailing = (code: string): void => {
  vi.spyOn(process, 'kill').mockImplementation((_pid, signal) => {
    if (signal === 0) return true;
    throw Object.assign(new Error(code), { code });
  });
};

describe('stopServer', () => {
  it('止めようとした瞬間に終わっていた（ESRCH）なら、止めなかった扱いで、情報を消す', () => {
    killFailing('ESRCH');
    expect(stopServer(root)).toBe(false);
    expect(fs.existsSync(serverFile(root))).toBe(false);
  });

  it('止める権限がない（EPERM）ときは、投げて、動いているサーバーの情報を残す', () => {
    killFailing('EPERM');
    expect(() => stopServer(root)).toThrow('EPERM');
    expect(fs.existsSync(serverFile(root))).toBe(true);
  });
});
