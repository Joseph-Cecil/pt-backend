/** Locked rate card from the redesign. Do not invent other prices. */
export const AD_PLACEMENTS = ["home_plate", "shop_list", "whatsapp_blast"] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];

export const AD_RATE_CARD_GHS: Record<AdPlacement, number> = {
  shop_list: 150,
  home_plate: 400,
  whatsapp_blast: 250,
};

export const AD_SLOT_WEEKS_AHEAD = 8;
export const AD_SOURCE_COOKIE = "ago_src_ad";
