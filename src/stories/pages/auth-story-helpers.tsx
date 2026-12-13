import type { SubmitResult } from "@/components/auth/form-parts";

/** Resolve after a short pause, like a network round trip. */
export function later<T>(value: T, ms = 900): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), ms));
}

export const succeed = (): Promise<SubmitResult> => later({ ok: true });

/** Never settles: keeps a form in its pending state. */
export const hang = (): Promise<SubmitResult> => new Promise(() => undefined);

export const fail =
  (error: string, field?: string) => (): Promise<SubmitResult> =>
    later({ ok: false, error, field });

export const worstCase = {
  name: "Maximiliana Alexandrina Montgomery-Featherstonehaugh von Habsburg-Lothringen",
  email:
    "maximiliana.alexandrina.montgomery-featherstonehaugh@a-very-long-subdomain.example-company-international.co.uk",
};
