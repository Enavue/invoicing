import { invoke, connected } from "./transport";
import { z } from "zod";
export const currencies = {
  PKR: "Pakistani Rupee",
  USD: "US Dollar",
  EUR: "Euro",
  GBP: "British Pound",
  AED: "UAE Dirham",
  SAR: "Saudi Riyal",
} as const;
export const details = z.object({
  name: z
    .string()
    .refine((v) => !/[\p{Cc}]/u.test(v), "Remove control characters")
    .transform((v) => v.trim())
    .pipe(
      z
        .string()
        .min(1, "Enter your business name")
        .refine(
          (v) => Array.from(v).length <= 100,
          "Use 100 characters or fewer",
        ),
    ),
  currency: z.enum(["PKR", "USD", "EUR", "GBP", "AED", "SAR"]),
});
export const request = details
  .extend({
    revision: z.number().int().nonnegative(),
    settings: z.record(z.string(), z.string()).optional(),
  })
  .strict();
const profile = request.extend({ id: z.uuid(), demo: z.boolean().optional() });
export type Profile = z.infer<typeof profile>;
export type Details = z.infer<typeof details>;
export const key = ["workspace"] as const;
export async function read() {
  if (!connected) return null;
  return profile.nullable().parse(await invoke("read_workspace"));
}
export async function save(input: z.infer<typeof request>) {
  return profile.parse(
    await invoke("save_workspace", { input: request.parse(input) }),
  );
}
