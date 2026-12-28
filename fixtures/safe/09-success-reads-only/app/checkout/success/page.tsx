import { auth } from "@/auth";
export default async function SuccessPage() {
  const session = await auth();
  const user = await prisma.user.findUnique({ where: { id: session.user.id } });
  const params = new URLSearchParams(); params.set("status", "paid");
  return <h1>{user.plan === "pro" ? "You're on Pro" : "Payment received, setting up your plan"}</h1>;
}
