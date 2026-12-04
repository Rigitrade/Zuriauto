/**
 * The police forces the system knows, one per account their fines are paid
 * to, with the address the office confirmed for naming drivers. The list
 * the office keeps them in under Fines (04.12.2026).
 *
 * Removing an address keeps the authority: its fines point at it, and the
 * next letter from it simply waits for the office again.
 */

import type { PrismaClient } from "@/generated/prisma/client";
import type { Actor } from "./events";
import { policeNameFrom } from "./policeName";

export async function listAuthorities(client: PrismaClient, organisationId: string) {
  const authorities = await client.fineAuthority.findMany({
    where: { organisationId },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      iban: true,
      email: true,
      confirmedAt: true,
      updatedAt: true,
      _count: { select: { fines: true } },
    },
  });
  return Promise.all(
    authorities.map(async ({ _count, ...authority }) => {
      // The newest letter's own name for the force; reading one per
      // authority is cheap at the handful a company deals with.
      const letter = await client.fineDocument.findFirst({
        where: { organisationId, fine: { authorityId: authority.id }, ocrText: { not: null } },
        orderBy: { uploadedAt: "desc" },
        select: { ocrText: true },
      });
      return {
        ...authority,
        email: authority.confirmedAt ? authority.email : null,
        policeName: policeNameFrom(letter?.ocrText),
        fines: _count.fines,
      };
    })
  );
}

/** Saves and confirms the address; false for another company's authority. */
export async function setAuthorityEmail(
  client: PrismaClient,
  organisationId: string,
  id: string,
  email: string | null,
  by: Actor,
  now: Date
): Promise<boolean> {
  const { count } = await client.fineAuthority.updateMany({
    where: { id, organisationId },
    data: email
      ? { email: email.trim().toLowerCase(), confirmedAt: now, confirmedById: by.id }
      : { email: null, confirmedAt: null, confirmedById: null },
  });
  return count === 1;
}
