import React, { useState } from 'react';

const initialNotifications = [
  { id: 'n1', message: 'New enterprise signup from Acme Corp', time: '2m ago', unread: true },
  { id: 'n2', message: 'Monthly invoice #1042 paid ($299)', time: '1h ago', unread: true },
  { id: 'n3', message: 'Weekly analytics report ready', time: '1d ago', unread: false }
];

export function NotificationsPanel() {
  const [notifications, setNotifications] = useState(initialNotifications);

  const handleOpenSettings = () => {
    alert('Notification preferences coming soon!');
  };

  return (
    <div>
      <h3>Notifications</h3>
      <button type="button" onClick={handleOpenSettings}>
        Preferences
      </button>
      <ul>
        {notifications.map((n) => (
          <li key={n.id}>
            {n.message} - <small>{n.time}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}
