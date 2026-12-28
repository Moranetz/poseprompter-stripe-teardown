import { auth } from "@/auth";
export async function POST(req: Request) {
  const session = await auth();
  const { packageId } = await req.json();
  return Response.json(await start(session.user.id, packageId));
}
