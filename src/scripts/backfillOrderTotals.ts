/**
 * Backfill for the delivery-fee revenue fix.
 *
 *  1. Order.grandTotal   — what the customer owes (subtotal + delivery + service).
 *                          Historical orders predate the field, so the payout and
 *                          dashboard fallbacks would otherwise recompute it on
 *                          every render.
 *  2. StaticOrder.trackingId / MobileMoneyRequest.trackingId
 *                        — public tracking moved from phone-number lookup (which
 *                          was enumerable) to an opaque code. Orders placed
 *                          before the change have none, and without one they
 *                          cannot be tracked at all.
 *  3. StaticOrder.phoneNumber — was stored as a Number, which stripped the
 *                          leading zero from every Ghanaian mobile number.
 *                          Converted to a string and the zero restored.
 *  4. StaticOrder.updatedAt / MobileMoneyRequest.updatedAt
 *                        — both payout aggregations $match on updatedAt, which
 *                          neither schema used to define, so every static-order
 *                          and mobile-money share computed to zero. Historical
 *                          rows only have createdAt, so that is the best
 *                          available approximation of when they were completed.
 *  5. StaticOrder.quote.deliveryFeeGhs
 *                        — unquoted static orders fell back to the live default
 *                          delivery fee, so a Settings change rewrote past
 *                          rider earnings. The current fee is stamped onto
 *                          paid/delivered ones.
 *
 * Safe to run repeatedly: every step only touches documents still missing the
 * field. Dry run by default.
 *
 *   npx ts-node src/scripts/backfillOrderTotals.ts          # report only
 *   npx ts-node src/scripts/backfillOrderTotals.ts --apply  # write changes
 */

import "dotenv/config";
import mongoose from "mongoose";
import Order from "../models/order";
import StaticOrder from "../models/staticOrder";
import MobileMoneyRequest from "../models/mobileMoneyRequest";
import { generateTrackingId } from "../utils/tracking";
import { resolveRiderShareRates } from "../services/weeklyPayouts";

const APPLY = process.argv.includes("--apply");

const MONGO_URI = process.env.MONGODB_CONNECTION_STRING;
if (!MONGO_URI) {
  console.error("MONGODB_CONNECTION_STRING is not set in .env");
  process.exit(1);
}

async function backfillGrandTotal() {
  // Match orders that genuinely still need a grandTotal: either the field is
  // absent, or it is zero while the parts it is derived from are not. Matching
  // every `grandTotal: 0` made the script report work pending forever on orders
  // whose amounts are legitimately zero.
  const filter = {
    $or: [
      { grandTotal: { $exists: false } },
      {
        grandTotal: 0,
        $expr: {
          $gt: [
            {
              $add: [
                { $ifNull: ["$totalAmount", 0] },
                { $ifNull: ["$deliveryFee", 0] },
                { $ifNull: ["$serviceFee", 0] },
              ],
            },
            0,
          ],
        },
      },
    ],
  };
  const pending = await Order.countDocuments(filter);
  console.log(`\nOrder.grandTotal — ${pending} order(s) to backfill`);

  if (pending === 0) return { matched: 0, changed: 0 };
  if (!APPLY) {
    const sample = await Order.find(filter)
      .select("totalAmount deliveryFee serviceFee")
      .limit(3)
      .lean();
    sample.forEach((o: any) => {
      const gt = (o.totalAmount || 0) + (o.deliveryFee || 0) + (o.serviceFee || 0);
      console.log(
        `   ${o._id}: ${o.totalAmount || 0} + ${o.deliveryFee || 0} + ${o.serviceFee || 0} -> ${gt}`
      );
    });
    return { matched: pending, changed: 0 };
  }

  const result = await Order.updateMany(filter, [
    {
      $set: {
        grandTotal: {
          $add: [
            { $ifNull: ["$totalAmount", 0] },
            { $ifNull: ["$deliveryFee", 0] },
            { $ifNull: ["$serviceFee", 0] },
          ],
        },
      },
    },
  ]);
  return { matched: result.matchedCount, changed: result.modifiedCount };
}

async function backfillUpdatedAt(model: any, label: string) {
  const filter = { updatedAt: { $exists: false } };
  const pending = await model.countDocuments(filter);
  console.log(`\n${label}.updatedAt — ${pending} document(s) to backfill`);

  if (pending === 0) return { matched: 0, changed: 0 };
  if (!APPLY) return { matched: pending, changed: 0 };

  // Seed updatedAt from createdAt. These rows carry no completion timestamp, so
  // a historical payout recomputed over an old week will place them by creation
  // date. Going forward Mongoose maintains updatedAt correctly.
  const result = await model.updateMany(filter, [
    { $set: { updatedAt: { $ifNull: ["$createdAt", new Date()] } } },
  ]);
  return { matched: result.matchedCount, changed: result.modifiedCount };
}


async function backfillTrackingIds(model: any, label: string, prefix: string) {
  const filter = { $or: [{ trackingId: { $exists: false } }, { trackingId: null }] };
  const pending = await model.countDocuments(filter);
  console.log(`
${label}.trackingId — ${pending} document(s) to backfill`);

  if (pending === 0) return { matched: 0, changed: 0 };
  if (!APPLY) {
    console.log(`   sample code: ${generateTrackingId(prefix)}`);
    return { matched: pending, changed: 0 };
  }

  // One at a time: each code must be unique, so they cannot come from a single
  // updateMany. Volumes here are small.
  const docs = await model.find(filter).select("_id").lean();
  let changed = 0;
  for (const doc of docs) {
    await model.updateOne({ _id: doc._id }, { $set: { trackingId: generateTrackingId(prefix) } });
    changed++;
  }
  return { matched: pending, changed };
}

async function backfillPhoneNumbers() {
  // Numeric phones lost their leading zero on write. A Ghanaian mobile number
  // is 10 digits starting 0, so a stored 9-digit value is a stripped one.
  const docs = await (StaticOrder as any)
    .find({ phoneNumber: { $type: "number" } })
    .select("_id phoneNumber")
    .lean();

  console.log(`
StaticOrder.phoneNumber — ${docs.length} numeric value(s) to convert`);
  if (docs.length === 0) return { matched: 0, changed: 0 };

  // Ghanaian mobiles are 10 digits starting 0 (e.g. 0244123456). Stored as a
  // number, the leading zero was lost. Two shapes appear in the data:
  //   9 digits            -> local number missing its zero      -> prepend 0
  //   12 digits from 233  -> country-code form, zero also lost  -> 0 + last 9
  // Anything else is left as-is: the digits are preserved exactly, just typed
  // as a string now, and guessing at malformed input would be worse.
  const restore = (value: number) => {
    const digits = String(value);
    if (digits.length === 9) return `0${digits}`;
    if (digits.length === 12 && digits.startsWith("233")) return `0${digits.slice(3)}`;
    return digits;
  };

  if (!APPLY) {
    docs.forEach((d: any) =>
      console.log(`   ${d._id}: ${d.phoneNumber} -> ${restore(d.phoneNumber)}`)
    );
    return { matched: docs.length, changed: 0 };
  }

  let changed = 0;
  for (const doc of docs) {
    await (StaticOrder as any).updateOne(
      { _id: doc._id },
      { $set: { phoneNumber: restore(doc.phoneNumber) } }
    );
    changed++;
  }
  return { matched: docs.length, changed };
}

async function backfillStaticDeliveryFees() {
  // Unquoted static orders fell back to the live default delivery fee in every
  // payout and ledger aggregation, so changing that setting rewrote earnings
  // for jobs already done. Stamp the current fee onto payable ones.
  const filter = {
    status: { $in: ["paid", "delivered"] },
    "quote.deliveryFeeGhs": { $exists: false },
  };
  const pending = await StaticOrder.countDocuments(filter);
  console.log(`\nStaticOrder.quote.deliveryFeeGhs — ${pending} payable order(s) to backfill`);

  if (pending === 0) return { matched: 0, changed: 0 };
  const { perOrderBaseFee } = await resolveRiderShareRates();
  console.log(`   fee to stamp: ₵${perOrderBaseFee}`);
  if (!APPLY) return { matched: pending, changed: 0 };

  // timestamps: false — payouts bucket jobs by updatedAt, so bumping it would
  // move historical jobs into the current week.
  const result = await StaticOrder.updateMany(
    filter,
    { $set: { "quote.deliveryFeeGhs": perOrderBaseFee } },
    { timestamps: false }
  );
  return { matched: result.matchedCount, changed: result.modifiedCount };
}

async function main() {
  await mongoose.connect(MONGO_URI as string);
  console.log(`Connected. Mode: ${APPLY ? "APPLY (writing)" : "DRY RUN (no writes)"}`);

  try {
    const orders = await backfillGrandTotal();
    const staticOrders = await backfillUpdatedAt(StaticOrder, "StaticOrder");
    const momo = await backfillUpdatedAt(MobileMoneyRequest, "MobileMoneyRequest");
    const staticCodes = await backfillTrackingIds(StaticOrder, "StaticOrder", "REQ");
    const momoCodes = await backfillTrackingIds(MobileMoneyRequest, "MobileMoneyRequest", "MM");
    const phones = await backfillPhoneNumbers();
    const staticFees = await backfillStaticDeliveryFees();

    console.log("\n─── Summary ───────────────────────────────");
    console.log(`Order.grandTotal              ${orders.changed}/${orders.matched} written`);
    console.log(`StaticOrder.updatedAt         ${staticOrders.changed}/${staticOrders.matched} written`);
    console.log(`MobileMoneyRequest.updatedAt  ${momo.changed}/${momo.matched} written`);
    console.log(`StaticOrder.trackingId        ${staticCodes.changed}/${staticCodes.matched} written`);
    console.log(`MobileMoneyRequest.trackingId ${momoCodes.changed}/${momoCodes.matched} written`);
    console.log(`StaticOrder.phoneNumber       ${phones.changed}/${phones.matched} converted`);
    console.log(`StaticOrder.quote.deliveryFee ${staticFees.changed}/${staticFees.matched} written`);
    if (!APPLY) console.log("\nDry run — re-run with --apply to write these changes.");
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error("Backfill failed:", err);
  process.exit(1);
});
