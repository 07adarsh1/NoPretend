import React, { useState } from 'react';

export function AvatarUpload() {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [uploaded, setUploaded] = useState(false);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const objectUrl = URL.createObjectURL(file);
    setPreviewUrl(objectUrl);
    setUploaded(true);
  };

  return (
    <div>
      <h3>Upload Avatar</h3>
      <input type="file" accept="image/*" onChange={handleFileUpload} />
      {previewUrl && <img src={previewUrl} alt="Avatar preview" />}
      {uploaded && <p>Avatar uploaded!</p>}
    </div>
  );
}
