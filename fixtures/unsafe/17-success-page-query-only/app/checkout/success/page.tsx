import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";

export default async function SuccessPage({ searchParams }: { searchParams: Promise<{ session_id?: string }> }) {
  const { session_id } = await searchParams;
  const session = await auth();
  if (!session_id || !session?.user) redirect("/pricing");
  await prisma.user.update({ where: { id: session.user.id }, data: { plan: "pro" } });
  return <h1>Thanks for upgrading!</h1>;
}
