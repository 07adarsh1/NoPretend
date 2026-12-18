import React, { useState } from 'react';

export function MockAuthForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleMockAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetch('/api/auth/mock-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
  };

  return (
    <form onSubmit={handleMockAuth}>
      <input type="email" aria-label="Mock Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input type="password" aria-label="Mock Password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button type="submit">Mock Sign In</button>
    </form>
  );
}
