import React, { useState } from 'react';

export function ModalDialog({ children }: { children: React.ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div>
      <button type="button" onClick={() => setIsOpen(true)}>
        Open Details
      </button>
      {isOpen && (
        <div onClick={() => setIsOpen(false)}>
          <div onClick={(e) => e.stopPropagation()}>
            {children}
            <button type="button" onClick={() => setIsOpen(false)}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
