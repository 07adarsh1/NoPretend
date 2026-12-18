import React, { useEffect, useState } from 'react';

export function ServiceWorkerDemo() {
  const [status, setStatus] = useState('');

  useEffect(() => {
    fetch('/api/sw-data')
      .then((r) => r.json())
      .then((d: { source?: string }) => setStatus(d.source ?? ''));
  }, []);

  return (
    <section>
      <h2>Service Worker Demo</h2>
      <p>{status}</p>
    </section>
  );
}
