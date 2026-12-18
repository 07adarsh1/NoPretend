declare const db: {
  profiles: { update: (args: unknown) => Promise<{ id: string; name: string; bio: string }> };
};

export async function updateProfileRecord(userId: string, name: string, bio: string) {
  return db.profiles.update({ where: { id: userId }, data: { name, bio } });
}
