import { testUsers } from './fixtures/mockUsers';

export function runTestFixtureSmokeCheck() {
  return testUsers.length === 2;
}
