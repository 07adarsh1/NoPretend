import React, { useEffect, useState } from 'react';

export function RealUploadPanel() {
  const [uploadedSrc, setUploadedSrc] = useState('');

  useEffect(() => {
    fetch('/api/upload')
      .then((r) => r.json())
      .then((d: { uploadedFile?: string }) => {
        if (d.uploadedFile) setUploadedSrc(d.uploadedFile);
      });
  }, []);

  const handleRealUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('avatar', file);
    const res = await fetch('/api/upload', { method: 'POST', body: formData });
    const data = (await res.json()) as { uploadedFile?: string };
    if (data.uploadedFile) setUploadedSrc(data.uploadedFile);
  };

  return (
    <section>
      <h2>Persisted File Upload</h2>
      <input type="file" accept="image/*" onChange={handleRealUpload} />
      {uploadedSrc && <img src={uploadedSrc} alt="Uploaded asset" />}
    </section>
  );
}
