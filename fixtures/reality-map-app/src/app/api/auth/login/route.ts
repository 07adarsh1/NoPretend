import { authenticateUser } from '../../../../services/authService';

export async function POST(request: Request) {
  const { email } = (await request.json()) as { email: string };
  const user = await authenticateUser(email);
  return Response.json({ authenticated: Boolean(user), user });
}
