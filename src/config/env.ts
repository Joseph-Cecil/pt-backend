import { z } from "zod";

const envSchema = z
  .object({
    MONGODB_CONNECTION_STRING: z.string().min(1, "MONGODB_CONNECTION_STRING is required"),
    JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters — generate one with: node -e \"console.log(require('crypto').randomBytes(64).toString('hex'))\""),
    CLOUDINARY_CLOUD_NAME: z.string().min(1, "CLOUDINARY_CLOUD_NAME is required"),
    CLOUDINARY_API_KEY: z.string().min(1, "CLOUDINARY_API_KEY is required"),
    CLOUDINARY_API_SECRET: z.string().min(1, "CLOUDINARY_API_SECRET is required"),
    RESEND_API_KEY: z.string().min(1, "RESEND_API_KEY is required"),
    /** Every new order is emailed here immediately. ADMIN_ALERT_EMAIL is the older name. */
    ADMIN_NOTIFY_EMAIL: z.union([z.string().email(), z.literal("")]).optional(),
    ADMIN_ALERT_EMAIL: z.union([z.string().email(), z.literal("")]).optional(),
    FRONTEND_URL: z.string().url("FRONTEND_URL must be a valid URL").optional(),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    FIREBASE_PROJECT_ID: z.string().min(1, "FIREBASE_PROJECT_ID is required"),
    FIREBASE_CLIENT_EMAIL: z.string().email("FIREBASE_CLIENT_EMAIL must be a valid email"),
    FIREBASE_PRIVATE_KEY: z.string().min(1, "FIREBASE_PRIVATE_KEY is required"),
    VAPID_PUBLIC_KEY: z.string().min(1, "VAPID_PUBLIC_KEY is required"),
    VAPID_PRIVATE_KEY: z.string().min(1, "VAPID_PRIVATE_KEY is required"),
    VAPID_SUBJECT: z.string().min(1, "VAPID_SUBJECT is required"),
    FROM_EMAIL: z.string().min(1).default("onboarding@resend.dev"),
    TEST_EMAIL: z.string().email().optional(),
    PORT: z.coerce.number().default(4000),
    SCHEDULED_ORDERS_INTERVAL_MS: z.coerce.number().int().min(1000).default(60_000),
    WHATSAPP_TEMPLATES_LIVE: z.enum(["true", "false"]).optional(),
    WHATSAPP_ACCESS_TOKEN: z.string().optional(),
    WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
    WHATSAPP_VERIFY_TOKEN: z.string().optional(),
    WHATSAPP_APP_SECRET: z.string().optional(),
    /** Production cookie SameSite. Prefer lax when SPA+API share a parent domain. */
    COOKIE_SAMESITE: z.enum(["strict", "lax", "none"]).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV === "production" && !data.FRONTEND_URL) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["FRONTEND_URL"],
        message:
          "FRONTEND_URL is required when NODE_ENV=production (password-reset and order emails)",
      });
    }
  });

const result = envSchema.safeParse(process.env);

if (!result.success) {
  console.error("\n❌ Invalid environment configuration:\n");
  result.error.issues.forEach((issue) => {
    console.error(`  • ${issue.path.join(".")}: ${issue.message}`);
  });
  console.error("\nFix the above issues in your .env file before starting the server.\n");
  process.exit(1);
}

export const env = result.data;
