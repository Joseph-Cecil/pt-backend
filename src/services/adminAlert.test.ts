import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adminAlertAttachments,
  adminAlertSubject,
  buildAdminOrderAlertEmail,
  playableVoiceNoteUrl,
  resolveAdminAlertEmail,
  sendAdminOrderAlert,
} from "../utils/adminOrderAlert";

const VOICE = "https://res.cloudinary.com/demo/video/upload/v17/static-orders/abc.webm";
const PHOTO = "https://res.cloudinary.com/demo/image/upload/v17/static-orders/list.png";

test("admin alert inbox comes from ADMIN_NOTIFY_EMAIL, then the older ADMIN_ALERT_EMAIL", () => {
  assert.equal(
    resolveAdminAlertEmail({ ADMIN_NOTIFY_EMAIL: " Ops@Example.com ", ADMIN_ALERT_EMAIL: "old@example.com" }),
    "ops@example.com"
  );
  assert.equal(resolveAdminAlertEmail({ ADMIN_ALERT_EMAIL: "old@example.com" }), "old@example.com");
  assert.equal(resolveAdminAlertEmail({ ADMIN_NOTIFY_EMAIL: "", ADMIN_ALERT_EMAIL: "old@example.com" }), "old@example.com");
  assert.equal(resolveAdminAlertEmail({}), null);
  assert.equal(resolveAdminAlertEmail({ ADMIN_NOTIFY_EMAIL: "not-an-email" }), null);
});

test("the admin alert shows contact buttons, items and total, and escapes customer text", () => {
  const built = buildAdminOrderAlertEmail({
    kind: "shop",
    reference: "#123456",
    subtitle: "Mama <script>alert(1)</script>",
    customer: { name: "Ama <b>Serwaa</b>", phone: "0245128890" },
    deliverTo: "12 Oxford St, Osu",
    items: [{ quantity: 2, name: "Rice", amountGhs: 60 }],
    totalGhs: 68,
    totalLabel: "Customer pays",
  });
  assert.ok(built.html.includes("tel:+233245128890"));
  assert.ok(built.html.includes("https://wa.me/233245128890"));
  assert.ok(built.html.includes("google.com/maps/search"));
  assert.ok(built.html.includes("GH₵60.00"));
  assert.ok(built.html.includes("GH₵68.00"));
  assert.ok(!built.html.includes("<script>alert(1)</script>"));
  assert.ok(built.html.includes("&lt;script&gt;"));
  assert.ok(built.text.includes("Customer pays: GH₵68.00"));
  assert.equal(built.attachments.length, 0);
  assert.equal(
    adminAlertSubject({ kind: "shop", reference: "#123456", subtitle: "Mama's", customer: { name: "Ama" }, totalGhs: 68 }),
    "🍽️ New shop order #123456 · Mama's · Ama · GH₵68.00"
  );
});

test("photos show inline and voice notes become a playable MP3, both attached", () => {
  const built = buildAdminOrderAlertEmail({
    kind: "static",
    reference: "REQ-AB12",
    customer: { name: "Kofi", phone: "0201234567" },
    photos: [PHOTO, "http://insecure.example.com/x.jpg"],
    voiceNoteUrl: VOICE,
  });
  assert.equal(playableVoiceNoteUrl(VOICE), "https://res.cloudinary.com/demo/video/upload/v17/static-orders/abc.mp3");
  assert.ok(built.html.includes("/image/upload/c_fill,w_528,h_400,q_auto,f_jpg/v17/static-orders/list.png"));
  assert.ok(built.html.includes("abc.mp3"));
  assert.ok(!built.html.includes("insecure.example.com"));
  assert.deepEqual(adminAlertAttachments({ kind: "static", reference: "REQ-AB12", customer: {}, photos: [PHOTO], voiceNoteUrl: VOICE }), [
    { filename: "voice-note-REQ-AB12.mp3", path: "https://res.cloudinary.com/demo/video/upload/v17/static-orders/abc.mp3" },
    {
      filename: "photo-1-REQ-AB12.jpg",
      path: "https://res.cloudinary.com/demo/image/upload/c_limit,w_1600,q_auto,f_jpg/v17/static-orders/list.png",
    },
  ]);
  assert.equal(built.attachments.length, 2);
});

test("no admin alert is sent when no inbox is configured", async () => {
  const before = process.env.ADMIN_NOTIFY_EMAIL;
  const beforeOld = process.env.ADMIN_ALERT_EMAIL;
  delete process.env.ADMIN_NOTIFY_EMAIL;
  delete process.env.ADMIN_ALERT_EMAIL;
  try {
    assert.equal(await sendAdminOrderAlert({ kind: "bin", reference: "x", customer: {} }), false);
  } finally {
    if (before !== undefined) process.env.ADMIN_NOTIFY_EMAIL = before;
    if (beforeOld !== undefined) process.env.ADMIN_ALERT_EMAIL = beforeOld;
  }
});
