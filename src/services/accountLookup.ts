import User, { STAFF_ROLES } from "../models/user";
import { phoneLookupVariants } from "../utils/phone";

/**
 * Who sent an inbound WhatsApp message? This only routes order actions —
 * it never signs anyone in. Staff numbers are matched by contact phone;
 * a customer is matched by their account number.
 */
export const findUserByWhatsAppSender = async (e164: string) => {
  const variants = phoneLookupVariants(e164);
  const verified = await User.findOne({ whatsappNumber: { $in: variants } });
  if (verified) return verified;
  return User.findOne({
    phoneNumber: { $in: variants },
    $or: [
      { role: { $in: [...STAFF_ROLES] } },
      { whatsappNumber: { $in: [null, ""] } },
    ],
  });
};
