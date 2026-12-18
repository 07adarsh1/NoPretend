export interface MockUser {
  id: string;
  name: string;
  email: string;
  role: 'Admin' | 'Member';
}

export const mockUsers: MockUser[] = [
  { id: 'u1', name: 'Sarah Jenkins', email: 'sarah@example.com', role: 'Admin' },
  { id: 'u2', name: 'Marcus Chen', email: 'marcus@example.com', role: 'Member' },
  { id: 'u3', name: 'Elena Rostova', email: 'elena@example.com', role: 'Member' }
];
