import React, { useState } from 'react';

export function CheckoutForm() {
  const [processing, setProcessing] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [transactionId, setTransactionId] = useState('');

  const handleCheckout = (e: React.FormEvent) => {
    e.preventDefault();
    setProcessing(true);
    setTimeout(() => {
      setTransactionId(`TXN-${Date.now()}`);
      setPaymentSuccess(true);
      setProcessing(false);
    }, 1200);
  };

  return (
    <form onSubmit={handleCheckout}>
      <h3>Complete Purchase</h3>
      <button type="submit" disabled={processing}>
        {processing ? 'Processing...' : 'Pay $99.00'}
      </button>
      {paymentSuccess && <p>Payment successful! Ref: {transactionId}</p>}
    </form>
  );
}
