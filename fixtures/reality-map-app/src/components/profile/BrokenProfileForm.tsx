import React, { useState } from 'react';

export function BrokenProfileForm() {
  const [bio, setBio] = useState('Initial static bio');
  const [saved, setSaved] = useState(false);

  const handleSaveDraftProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setSaved(true);
  };

  return (
    <form onSubmit={handleSaveDraftProfile}>
      <label htmlFor="draft-bio">Draft Bio</label>
      <input
        id="draft-bio"
        aria-label="Draft Bio"
        placeholder="Enter draft bio"
        value={bio}
        onChange={(e) => setBio(e.target.value)}
      />
      <button type="submit">Save Draft Profile</button>
      {saved && <p>{bio}</p>}
    </form>
  );
}
