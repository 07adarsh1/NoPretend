import React, { useState } from 'react';

export function CheckoutPanel() {
  const [paid, setPaid] = useState(false);
  const [txId, setTxId] = useState('');

  const handleCheckout = (e: React.FormEvent) => {
    e.preventDefault();
    setTimeout(() => {
      setTxId(`TXN-${Date.now()}`);
      setPaid(true);
    }, 800);
  };

  return (
    <form onSubmit={handleCheckout}>
      <button type="submit">Pay $49.00</button>
      {paid && <p>Order confirmed: {txId}</p>}
    </form>
  );
}
