import { updateProfileRecord } from '../../../services/profileService';

declare const ProfileSchema: { safeParse: (input: unknown) => { success: boolean; data: { name: string; bio: string } } };

export async function PATCH(request: Request) {
  const body = await request.json();
  const parsed = ProfileSchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: 'Invalid input' }, { status: 400 });
  }
  const updated = await updateProfileRecord('usr_current', parsed.data.name, parsed.data.bio);
  return Response.json({ profile: updated });
}
