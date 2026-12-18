import React, { useState } from 'react';

export function CopyCodeButton({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <button type="button" onClick={handleCopy}>
      {copied ? 'Copied!' : 'Copy'}
    </button>
  );
}
