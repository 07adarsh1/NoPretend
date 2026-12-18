export async function GET() {
  return Response.json({ uploadedFile: '/uploads/synthetic-avatar.png' });
}

export async function POST(request: Request) {
  const formData = await request.formData();
  const file = formData.get('avatar');
  return Response.json({ uploadedFile: file ? '/uploads/synthetic-avatar.png' : null });
}
