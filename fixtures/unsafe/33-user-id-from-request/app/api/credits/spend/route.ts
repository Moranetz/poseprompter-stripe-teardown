import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";

export async function POST(req: Request) {
  const session = await auth();
  if (!session) return new Response("Unauthorized", { status: 401 });
  const { userId, amount } = await req.json();
  await prisma.user.update({ where: { id: userId }, data: { credits: { decrement: amount } } });
  return Response.json({ ok: true });
}
