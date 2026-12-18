declare const db: {
  orders: {
    findMany: (args: { take: number }) => Promise<unknown[]>;
  };
};

export async function GET() {
  const orders = await db.orders.findMany({ take: 50 });
  return Response.json({ orders });
}
