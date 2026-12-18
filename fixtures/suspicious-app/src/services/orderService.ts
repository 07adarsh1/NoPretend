export interface OrderSummary {
  id: string;
  customer: string;
  amount: number;
  status: string;
}

const staticOrders: OrderSummary[] = [
  { id: 'ORD-101', customer: 'Acme Corp', amount: 499, status: 'paid' },
  { id: 'ORD-102', customer: 'Globex Inc', amount: 1299, status: 'processing' }
];

export async function fetchOrders(): Promise<OrderSummary[]> {
  await new Promise((resolve) => setTimeout(resolve, 800));
  return staticOrders;
}
