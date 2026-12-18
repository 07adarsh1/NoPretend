import React from 'react';
import { faker } from '@faker-js/faker';
import { mockUsers } from '../mocks/users';

export function UserDirectory() {
  const generatedUser = {
    id: faker.string.uuid(),
    name: faker.person.fullName(),
    email: faker.internet.email()
  };

  return (
    <div>
      <h2>Team Directory</h2>
      <ul>
        {[...mockUsers, { ...generatedUser, role: 'Member' }].map((u) => (
          <li key={u.id}>
            {u.name} ({u.email})
          </li>
        ))}
      </ul>
    </div>
  );
}
