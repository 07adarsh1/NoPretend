import React, { useEffect, useState } from 'react';

export function LocalNotesForm() {
  const [note, setNote] = useState('');
  const [savedNote, setSavedNote] = useState('');

  useEffect(() => {
    const stored = window.localStorage.getItem('nopretend_local_note') ?? '';
    setSavedNote(stored);
  }, []);

  const handleSaveLocalNote = (e: React.FormEvent) => {
    e.preventDefault();
    window.localStorage.setItem('nopretend_local_note', note);
    setSavedNote(note);
  };

  return (
    <form onSubmit={handleSaveLocalNote}>
      <input
        aria-label="Local Note"
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      <button type="submit">Save Local Note</button>
      <p>{savedNote}</p>
    </form>
  );
}
