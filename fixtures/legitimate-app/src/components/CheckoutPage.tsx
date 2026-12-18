import React, { useState } from 'react';

export function CheckoutPage({ cartId }: { cartId: string }) {
  const [isPaying, setIsPaying] = useState(false);
  const [orderId, setOrderId] = useState<string | null>(null);

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsPaying(true);
    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cartId })
      });
      const data = (await res.json()) as { orderId: string };
      setOrderId(data.orderId);
    } finally {
      setIsPaying(false);
    }
  };

  return (
    <form onSubmit={handleCheckout}>
      <button type="submit" disabled={isPaying}>
        Complete Order
      </button>
      {orderId && <p>Order confirmed: {orderId}</p>}
    </form>
  );
}
