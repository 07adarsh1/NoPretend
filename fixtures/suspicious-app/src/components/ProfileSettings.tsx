import React, { useState } from 'react';

export function ProfileSettings() {
  const [profile, setProfile] = useState({
    name: 'Sarah Jenkins',
    email: 'sarah@example.com',
    role: 'Admin'
  });
  const [draftName, setDraftName] = useState(profile.name);

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    setProfile({ ...profile, name: draftName });
  };

  return (
    <form onSubmit={handleSaveProfile}>
      <h3>Profile Settings</h3>
      <p>Signed in as {profile.name} ({profile.email})</p>
      <input
        value={draftName}
        onChange={(e) => setDraftName(e.target.value)}
      />
      <button type="submit">Save Profile</button>
    </form>
  );
}
