import { sendEmail } from "./emailServices";
import { toE164Gh } from "./phone";

/**
 * Inbox that receives an immediate email for every new order, so the studio
 * can pick it up from email alone. ADMIN_ALERT_EMAIL is the older name for
 * the same setting, kept working.
 */
export const resolveAdminAlertEmail = (
  source: Record<string, string | undefined> = process.env
): string | null => {
  const value = (source.ADMIN_NOTIFY_EMAIL || source.ADMIN_ALERT_EMAIL || "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) ? value : null;
};

export const adminAlertEmail = (): string | null => resolveAdminAlertEmail();

export type AdminAlertKind = "shop" | "static" | "momo" | "gas" | "wellness" | "bin";

const KINDS: Record<AdminAlertKind, { label: string; emoji: string; accent: string; tint: string }> = {
  shop: { label: "Shop order", emoji: "🍽️", accent: "#6d28d9", tint: "#f5f3ff" },
  static: { label: "Buy-for-me order", emoji: "🛍️", accent: "#1d4ed8", tint: "#eff6ff" },
  momo: { label: "Mobile money request", emoji: "💰", accent: "#b45309", tint: "#fffbeb" },
  gas: { label: "Gas refill order", emoji: "🔥", accent: "#c2410c", tint: "#fff7ed" },
  wellness: { label: "Wellness order", emoji: "🩺", accent: "#0f766e", tint: "#f0fdfa" },
  bin: { label: "Bin pickup", emoji: "🗑️", accent: "#15803d", tint: "#f0fdf4" },
};

export interface AdminOrderAlert {
  kind: AdminAlertKind;
  /** Order number or tracking code, shown large in the header. */
  reference: string;
  /** Short context under the title, e.g. the shop name or "via WhatsApp". */
  subtitle?: string;
  customer: { name?: string | null; phone?: string | null };
  deliverTo?: string | null;
  /** Label/value facts such as network, cylinder size or pickup window. */
  details?: { label: string; value: string }[];
  items?: { quantity: number; name: string; amountGhs?: number }[];
  /** Free-text shopping list or request in the customer's own words. */
  request?: string | null;
  notes?: string | null;
  /** Highlighted callout for anything that needs attention first. */
  warning?: string | null;
  totalGhs?: number;
  totalLabel?: string;
  totalNote?: string;
  photos?: string[];
  voiceNoteUrl?: string | null;
  placedAt?: Date;
}

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

const multiline = (value: string) => escapeHtml(value).replace(/\r?\n/g, "<br>");

const ghs = (amount: number) => `GH₵${Number(amount || 0).toFixed(2)}`;

const isHttpsUrl = (u: unknown): u is string =>
  typeof u === "string" && /^https:\/\/[^\s"'<>]+$/i.test(u) && u.length < 2048;

const CLOUDINARY = /^https:\/\/res\.cloudinary\.com\//i;

/** Insert a Cloudinary transformation; other hosts are returned unchanged. */
const cloudinaryTransform = (url: string, transform: string) =>
  CLOUDINARY.test(url) ? url.replace(/\/(image|video)\/upload\//, `/$1/upload/${transform}/`) : url;

/**
 * Voice notes are recorded as webm/ogg, which Gmail and iPhones can't play.
 * Cloudinary converts on the fly when the extension is changed to .mp3.
 */
export const playableVoiceNoteUrl = (url: string): string => {
  if (!CLOUDINARY.test(url) || !/\/video\/upload\//.test(url)) return url;
  const [base, query] = url.split("?");
  const mp3 = /\.[a-z0-9]{2,5}$/i.test(base) ? base.replace(/\.[a-z0-9]{2,5}$/i, ".mp3") : `${base}.mp3`;
  return query ? `${mp3}?${query}` : mp3;
};

const extensionOf = (url: string, fallback: string) => {
  const match = url.split("?")[0].match(/\.([a-z0-9]{2,5})$/i);
  return match ? match[1].toLowerCase() : fallback;
};

const safeFileRef = (reference: string) => reference.replace(/[^a-z0-9-]/gi, "").slice(0, 40) || "order";

export const adminAlertAttachments = (alert: AdminOrderAlert) => {
  const ref = safeFileRef(alert.reference);
  const files: { filename: string; path: string }[] = [];
  if (isHttpsUrl(alert.voiceNoteUrl)) {
    const path = playableVoiceNoteUrl(alert.voiceNoteUrl);
    files.push({ filename: `voice-note-${ref}.${extensionOf(path, "mp3")}`, path });
  }
  (alert.photos || []).filter(isHttpsUrl).slice(0, 5).forEach((url, i) => {
    const path = cloudinaryTransform(url, "c_limit,w_1600,q_auto,f_jpg");
    files.push({ filename: `photo-${i + 1}-${ref}.${CLOUDINARY.test(url) ? "jpg" : extensionOf(url, "jpg")}`, path });
  });
  return files;
};

const phoneLinks = (phone?: string | null) => {
  if (!phone) return null;
  const e164 = toE164Gh(phone);
  const digits = (e164 || phone).replace(/[^\d+]/g, "");
  if (!digits) return null;
  return {
    tel: `tel:${digits}`,
    whatsapp: e164 ? `https://wa.me/${e164.slice(1)}` : null,
  };
};

const formatPlacedAt = (date: Date) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Accra",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);

const dashboardUrl = () =>
  `${(process.env.FRONTEND_URL || "https://agodeliver.onrender.com").replace(/\/+$/, "")}/super-admin`;

export const adminAlertSubject = (alert: AdminOrderAlert) => {
  const kind = KINDS[alert.kind];
  const who = alert.customer.name || alert.customer.phone || "Customer";
  return [
    `${kind.emoji} New ${kind.label.toLowerCase()} ${alert.reference}`,
    alert.subtitle,
    who,
    typeof alert.totalGhs === "number" ? ghs(alert.totalGhs) : null,
  ]
    .filter(Boolean)
    .join(" · ");
};

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const sectionLabel = (text: string) =>
  `<div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#6b7280;margin:0 0 8px">${escapeHtml(text)}</div>`;

const button = (href: string, label: string, bg: string, color = "#ffffff") =>
  `<td style="padding:0 8px 8px 0"><a href="${escapeHtml(href)}" style="display:inline-block;background:${bg};color:${color};font-family:${FONT};font-size:15px;font-weight:700;text-decoration:none;padding:12px 18px;border-radius:10px;mso-padding-alt:0">${label}</a></td>`;

const section = (inner: string, last = false) =>
  `<tr><td style="padding:20px 28px;${last ? "" : "border-bottom:1px solid #eef0f3"}">${inner}</td></tr>`;

export const buildAdminOrderAlertEmail = (alert: AdminOrderAlert) => {
  const kind = KINDS[alert.kind];
  const subject = adminAlertSubject(alert);
  const placed = formatPlacedAt(alert.placedAt ?? new Date());
  const links = phoneLinks(alert.customer.phone);
  const photos = (alert.photos || []).filter(isHttpsUrl).slice(0, 5);
  const voice = isHttpsUrl(alert.voiceNoteUrl) ? alert.voiceNoteUrl : null;
  const items = alert.items || [];
  const details = (alert.details || []).filter((d) => d.value);
  const hasMedia = photos.length > 0 || Boolean(voice);

  const preheader = [
    alert.customer.name,
    alert.customer.phone,
    typeof alert.totalGhs === "number" ? ghs(alert.totalGhs) : null,
    alert.deliverTo ? `to ${alert.deliverTo}` : null,
    voice ? "voice note" : null,
    photos.length ? `${photos.length} photo${photos.length > 1 ? "s" : ""}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const rows: string[] = [];

  if (alert.warning) {
    rows.push(
      `<tr><td style="padding:16px 28px 0"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fef3c7;border:1px solid #fcd34d;border-radius:12px"><tr><td style="padding:12px 16px;font-size:14px;line-height:20px;color:#92400e;font-weight:600">⚠️ ${escapeHtml(alert.warning)}</td></tr></table></td></tr>`
    );
  }

  const contactButtons = links
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:14px"><tr>${button(links.tel, "📞 Call", "#111827")}${
        links.whatsapp ? button(links.whatsapp, "💬 WhatsApp", "#16a34a") : ""
      }</tr></table>`
    : "";
  rows.push(
    section(
      `${sectionLabel("Customer")}
      <div style="font-size:20px;line-height:26px;font-weight:700;color:#111827">${escapeHtml(alert.customer.name || "Not given")}</div>
      ${alert.customer.phone ? `<div style="font-size:17px;line-height:24px;color:#374151;margin-top:2px">${escapeHtml(alert.customer.phone)}</div>` : ""}
      ${contactButtons}`
    )
  );

  if (alert.deliverTo) {
    const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(alert.deliverTo)}`;
    rows.push(
      section(
        `${sectionLabel("Deliver to")}
        <div style="font-size:16px;line-height:23px;color:#111827">📍 ${multiline(alert.deliverTo)}</div>
        <a href="${escapeHtml(maps)}" style="display:inline-block;margin-top:8px;font-size:14px;font-weight:600;color:${kind.accent};text-decoration:none">Open in Google Maps →</a>`
      )
    );
  }

  if (alert.request) {
    rows.push(
      section(
        `${sectionLabel("What they want")}
        <div style="background:${kind.tint};border-left:4px solid ${kind.accent};border-radius:8px;padding:14px 16px;font-size:16px;line-height:24px;color:#111827">${multiline(alert.request)}</div>`
      )
    );
  }

  if (voice) {
    rows.push(
      section(
        `${sectionLabel("Voice note")}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px"><tr><td style="padding:16px">
          <table role="presentation" cellpadding="0" cellspacing="0"><tr>${button(playableVoiceNoteUrl(voice), "▶ Play voice note", kind.accent)}</tr></table>
          <div style="font-size:13px;line-height:19px;color:#6b7280">Also attached to this email as an MP3 — it plays right inside Gmail.</div>
        </td></tr></table>`
      )
    );
  }

  if (photos.length) {
    const cells = photos.map((url, i) => {
      const thumb = cloudinaryTransform(url, "c_fill,w_528,h_400,q_auto,f_jpg");
      return `<td width="50%" valign="top" style="padding:0 ${i % 2 === 0 ? "6px" : "0"} 12px ${i % 2 === 1 ? "6px" : "0"}"><a href="${escapeHtml(url)}" style="text-decoration:none"><img src="${escapeHtml(thumb)}" alt="Photo ${i + 1}" width="264" style="display:block;width:100%;max-width:264px;height:auto;border-radius:10px;border:1px solid #e5e7eb"></a></td>`;
    });
    const photoRows: string[] = [];
    for (let i = 0; i < cells.length; i += 2) {
      photoRows.push(`<tr>${cells[i]}${cells[i + 1] || '<td width="50%"></td>'}</tr>`);
    }
    rows.push(
      section(
        `${sectionLabel(`Photos (${photos.length})`)}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${photoRows.join("")}</table>
        <div style="font-size:13px;line-height:19px;color:#6b7280">Tap a photo to open it full size. Copies are attached too.</div>`
      )
    );
  }

  if (details.length) {
    rows.push(
      section(
        `${sectionLabel("Details")}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${details
          .map(
            (d) =>
              `<tr><td valign="top" style="padding:6px 12px 6px 0;font-size:14px;color:#6b7280;width:38%">${escapeHtml(d.label)}</td><td valign="top" style="padding:6px 0;font-size:15px;color:#111827;font-weight:600">${multiline(d.value)}</td></tr>`
          )
          .join("")}</table>`
      )
    );
  }

  if (items.length || typeof alert.totalGhs === "number") {
    const itemRows = items
      .map(
        (item) =>
          `<tr><td valign="top" style="padding:10px 0;border-bottom:1px solid #f1f2f4;font-size:15px;color:#111827"><span style="display:inline-block;min-width:34px;font-weight:700;color:${kind.accent}">${Number(item.quantity || 1)}×</span>${escapeHtml(item.name)}</td><td valign="top" align="right" style="padding:10px 0;border-bottom:1px solid #f1f2f4;font-size:15px;color:#374151;white-space:nowrap">${typeof item.amountGhs === "number" ? ghs(item.amountGhs) : ""}</td></tr>`
      )
      .join("");
    const totalRow =
      typeof alert.totalGhs === "number"
        ? `<tr><td style="padding:14px 0 0;font-size:16px;font-weight:700;color:#111827">${escapeHtml(alert.totalLabel || "Total")}</td><td align="right" style="padding:14px 0 0;font-size:22px;font-weight:800;color:${kind.accent};white-space:nowrap">${ghs(alert.totalGhs)}</td></tr>${
            alert.totalNote
              ? `<tr><td colspan="2" style="padding:4px 0 0;font-size:13px;color:#6b7280">${escapeHtml(alert.totalNote)}</td></tr>`
              : ""
          }`
        : "";
    rows.push(
      section(
        `${sectionLabel(items.length ? `Items (${items.length})` : "Payment")}
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${itemRows}${totalRow}</table>`
      )
    );
  }

  if (alert.notes) {
    rows.push(
      section(
        `${sectionLabel("Customer notes")}
        <div style="font-size:15px;line-height:22px;color:#374151;font-style:italic">“${multiline(alert.notes)}”</div>`
      )
    );
  }

  rows.push(
    section(
      `<table role="presentation" cellpadding="0" cellspacing="0"><tr>${button(dashboardUrl(), "Open dashboard →", kind.accent)}</tr></table>
      ${hasMedia ? `<div style="font-size:12px;line-height:18px;color:#9ca3af;margin-top:4px">Photo and voice links stop working 3 days after the order. The attached copies stay in this email.</div>` : ""}`,
      true
    )
  );

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f3f4f6;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${escapeHtml(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3f4f6">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;font-family:${FONT};box-shadow:0 1px 3px rgba(0,0,0,0.08)">
<tr><td style="background:${kind.accent};padding:24px 28px;color:#ffffff">
  <div style="font-size:12px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;opacity:0.85">${kind.emoji} New ${escapeHtml(kind.label)}</div>
  <div style="font-size:28px;line-height:34px;font-weight:800;margin-top:6px">${escapeHtml(alert.reference)}</div>
  ${alert.subtitle ? `<div style="font-size:16px;line-height:22px;font-weight:600;margin-top:4px">${escapeHtml(alert.subtitle)}</div>` : ""}
  <div style="font-size:13px;margin-top:8px;opacity:0.85">${escapeHtml(placed)}</div>
</td></tr>
${rows.join("\n")}
</table>
<div style="font-family:${FONT};font-size:12px;color:#9ca3af;margin-top:14px">AgoDeliver order alert</div>
</td></tr>
</table>
</body>
</html>`;

  const text = [
    `NEW ${kind.label.toUpperCase()} — ${alert.reference}${alert.subtitle ? ` (${alert.subtitle})` : ""}`,
    placed,
    "",
    ...(alert.warning ? [`!! ${alert.warning}`, ""] : []),
    `Customer: ${alert.customer.name || "Not given"}`,
    ...(alert.customer.phone ? [`Phone: ${alert.customer.phone}`] : []),
    ...(links?.whatsapp ? [`WhatsApp: ${links.whatsapp}`] : []),
    ...(alert.deliverTo ? [`Deliver to: ${alert.deliverTo}`] : []),
    ...(alert.request ? ["", "What they want:", alert.request] : []),
    ...(voice ? ["", `Voice note: ${playableVoiceNoteUrl(voice)}`] : []),
    ...(photos.length ? ["", "Photos:", ...photos] : []),
    ...(details.length ? ["", ...details.map((d) => `${d.label}: ${d.value}`)] : []),
    ...(items.length
      ? ["", "Items:", ...items.map((i) => `  ${i.quantity} x ${i.name}${typeof i.amountGhs === "number" ? ` — ${ghs(i.amountGhs)}` : ""}`)]
      : []),
    ...(typeof alert.totalGhs === "number"
      ? ["", `${alert.totalLabel || "Total"}: ${ghs(alert.totalGhs)}${alert.totalNote ? ` (${alert.totalNote})` : ""}`]
      : []),
    ...(alert.notes ? ["", `Notes: ${alert.notes}`] : []),
    "",
    `Dashboard: ${dashboardUrl()}`,
  ].join("\n");

  return { subject, html, text, attachments: adminAlertAttachments(alert) };
};

/** Email the admin inbox about a new order. Resolves false when not configured. */
export const sendAdminOrderAlert = async (alert: AdminOrderAlert): Promise<boolean> => {
  const to = adminAlertEmail();
  if (!to) return false;
  const { attachments, ...email } = buildAdminOrderAlertEmail(alert);
  try {
    await sendEmail({ to, ...email, attachments });
  } catch (error) {
    if (!attachments.length) throw error;
    // A media file that can't be fetched must not cost us the alert itself.
    console.error("Admin alert with attachments failed; resending without them", error);
    await sendEmail({ to, ...email });
  }
  return true;
};
