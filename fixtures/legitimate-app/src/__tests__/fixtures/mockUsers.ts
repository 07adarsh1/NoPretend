import { faker } from '@faker-js/faker';

export const testUsers = [
  { id: 'test-1', name: faker.person.fullName(), email: 'test1@example.com' },
  { id: 'test-2', name: 'Test User', email: 'test2@example.com' }
];
