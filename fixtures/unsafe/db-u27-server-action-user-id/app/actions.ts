"use server";
import { prisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";

export async function addCredits(userId: string, amount: number) {
  await prisma.user.update({ where: { id: userId }, data: { credits: { increment: amount } } });
}
