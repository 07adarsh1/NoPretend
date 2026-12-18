declare const db: {
  users: { findUnique: (args: unknown) => Promise<{ id: string; email: string } | null> };
};

export async function authenticateUser(email: string) {
  return db.users.findUnique({ where: { email } });
}
