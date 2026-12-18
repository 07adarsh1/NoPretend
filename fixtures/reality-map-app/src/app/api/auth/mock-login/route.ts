export async function POST(request: Request) {
  const body = (await request.json()) as { email?: string };
  return Response.json(
    {
      token: 'mock-jwt-token-demo',
      isMock: true,
      user: { id: 'mock_1', email: body.email ?? 'mock@example.com' }
    },
    { headers: { 'x-nopretend-mock': 'true' } }
  );
}
