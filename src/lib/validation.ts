import { z } from "zod";

export const enquirySchema = z.object({
  customerName: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(80, "Name is too long"),
  mobile: z
    .string()
    .trim()
    .regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  city: z.string().trim().min(2, "City is required").max(60, "City is too long"),
  serviceId: z.coerce
    .number()
    .int("Select a service")
    .min(1, "Select a valid service")
    .max(3, "Select a valid service"),
  description: z
    .string()
    .trim()
    .min(5, "Describe the requirement in at least 5 characters")
    .max(2000, "Description is too long"),
});

export type EnquiryFormValues = z.infer<typeof enquirySchema>;

export function zodMessage(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input";
}
