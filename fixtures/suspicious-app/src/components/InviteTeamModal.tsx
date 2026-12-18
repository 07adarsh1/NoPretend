import React, { useState } from 'react';

export function InviteTeamModal() {
  const [inviteEmail, setInviteEmail] = useState('');

  const handleSendInvite = () => {
    console.log('Inviting teammate:', inviteEmail);
  };

  return (
    <div>
      <h3>Invite Team Member</h3>
      <input
        type="email"
        value={inviteEmail}
        onChange={(e) => setInviteEmail(e.target.value)}
      />
      <button type="button" onClick={handleSendInvite}>
        Send Invite
      </button>
    </div>
  );
}
