import React, { useState } from 'react';
import { loginClient } from '../../clients/authClient';

export function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    await loginClient(email, password);
  };

  return (
    <form onSubmit={handleLogin}>
      <input type="email" aria-label="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input type="password" aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button type="submit">Sign In</button>
    </form>
  );
}
