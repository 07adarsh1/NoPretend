import React, { useState } from 'react';

export function AvatarUploadPanel() {
  const [previewUrl, setPreviewUrl] = useState('');

  const handleUploadFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreviewUrl(URL.createObjectURL(file));
  };

  return (
    <section>
      <h2>Upload Avatar</h2>
      <input type="file" accept="image/*" onChange={handleUploadFile} />
      {previewUrl && <img src={previewUrl} alt="Avatar preview" />}
    </section>
  );
}
