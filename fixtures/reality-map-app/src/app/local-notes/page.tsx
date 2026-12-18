import React from 'react';
import { LocalNotesForm } from '../../components/notes/LocalNotesForm';

export default function LocalNotesPage() {
  return (
    <main>
      <h1>Local Notes (localStorage only)</h1>
      <LocalNotesForm />
    </main>
  );
}
