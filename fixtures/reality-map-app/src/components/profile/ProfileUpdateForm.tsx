import React, { useState } from 'react';
import { updateProfileClient } from '../../clients/profileClient';

export function ProfileUpdateForm() {
  const [name, setName] = useState('');
  const [bio, setBio] = useState('');
  const [saved, setSaved] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateProfileClient(name, bio);
    setSaved(true);
  };

  return (
    <form onSubmit={handleSaveProfile}>
      <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
      <textarea aria-label="Bio" value={bio} onChange={(e) => setBio(e.target.value)} />
      <button type="submit">Update Profile</button>
      {saved && <p>Saved</p>}
    </form>
  );
}
