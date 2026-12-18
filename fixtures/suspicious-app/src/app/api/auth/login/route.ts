export async function POST(request: Request) {
  const body = (await request.json()) as { email?: string };

  return Response.json({
    token: 'mock-jwt-token-12345',
    user: {
      id: 'usr_1',
      email: body.email ?? 'admin@example.com',
      role: 'admin'
    }
  });
}
