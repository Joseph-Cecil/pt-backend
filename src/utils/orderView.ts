/**
 * Order as shops and riders may see it. The populated customer record carries
 * email, address, push token and loyalty data; they only need who to call.
 */
export const orderForStaff = (order: any) => {
  const plain = typeof order?.toObject === "function" ? order.toObject() : { ...order };
  const user = plain.user;
  if (user && typeof user === "object" && "_id" in user && ("name" in user || "role" in user)) {
    plain.user = { _id: user._id, name: user.name, phoneNumber: user.phoneNumber };
  }
  return plain;
};

/** Populate argument for the same limited customer fields. */
export const STAFF_CUSTOMER_FIELDS = "name phoneNumber";
