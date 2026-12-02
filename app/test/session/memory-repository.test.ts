import { InMemorySessionLock, InMemorySessionRepository } from '../../src/shared';
import { sessionRepositoryContract } from '../support/repository-contract';

sessionRepositoryContract('InMemorySessionRepository', () => {
  const repo = new InMemorySessionRepository();
  return { repo, lock: new InMemorySessionLock(), reopen: () => repo, cleanup: () => undefined };
});
