/**
 * Built-in Ghana festive banner templates.
 *
 * This is the only list: both frontends read it from GET /api/config/festive-themes.
 * To add a theme, add a row here and put the same <id>.webp in
 * public/banners/festive/ in pt-frontend and pt-frontend-mobile.
 *
 * A theme only picks artwork. It carries no dates on purpose: a promo runs for
 * exactly the days its owner chose.
 */
export const FESTIVE_THEME_IDS = [
  "new-year",
  "independence-day",
  "good-friday",
  "easter",
  "eid-al-fitr",
  "eid-al-adha",
  "labour-day",
  "republic-day",
  "founders-day",
  "homowo",
  "kwame-nkrumah-day",
  "farmers-day",
  "christmas",
  "boxing-day",
] as const;

export type FestiveThemeId = (typeof FESTIVE_THEME_IDS)[number];

export type FestiveTheme = {
  id: FestiveThemeId;
  label: string;
  /** Served by the frontends themselves, so it is relative to their origin. */
  imagePath: string;
  altText: string;
};

const DETAILS: Record<FestiveThemeId, { label: string; altText: string }> = {
  "new-year": {
    label: "New Year",
    altText: "Fireworks over the Black Star Gate in Accra at night",
  },
  "independence-day": {
    label: "Independence Day",
    altText: "Two Ghana flags crossed behind a pair of kente-wrapped drums",
  },
  "good-friday": {
    label: "Good Friday",
    altText: "A wooden cross draped in purple cloth at dawn, with palm fronds and an oil lamp",
  },
  easter: {
    label: "Easter",
    altText: "A basket of lilies and patterned eggs, with paragliders over the Kwahu hills",
  },
  "eid-al-fitr": {
    label: "Eid al-Fitr",
    altText: "A crescent moon over a northern Ghana mosque, with lanterns and a plate of dates",
  },
  "eid-al-adha": {
    label: "Eid al-Adha",
    altText: "A white ram with a woven collar in front of a golden crescent moon",
  },
  "labour-day": {
    label: "Labour Day",
    altText: "Tools of many trades: a hard hat, hammer, sewing machine, market basket and rider's helmet",
  },
  "republic-day": {
    label: "Republic Day",
    altText: "A red, gold and green durbar umbrella over a golden stool with a black star",
  },
  "founders-day": {
    label: "Founders' Day",
    altText: "A lit torch and a black star between six kente-draped stools",
  },
  homowo: {
    label: "Homowo",
    altText: "Kpokpoi with smoked fish, palm nut soup, fresh maize and Ga drums",
  },
  "kwame-nkrumah-day": {
    label: "Kwame Nkrumah Day",
    altText: "The Kwame Nkrumah Mausoleum in Accra with its fountains",
  },
  "farmers-day": {
    label: "Farmers' Day",
    altText: "A harvest basket of cocoa, plantain, maize, tomatoes and pineapple",
  },
  christmas: {
    label: "Christmas",
    altText: "Kente and wax-print gift boxes beside a palm tree with fairy lights",
  },
  "boxing-day": {
    label: "Boxing Day",
    altText: "An open kente gift box bursting with confetti, beside a pot of rice and sobolo",
  },
};

export const FESTIVE_THEMES: readonly FestiveTheme[] = FESTIVE_THEME_IDS.map((id) => ({
  id,
  ...DETAILS[id],
  imagePath: `/banners/festive/${id}.webp`,
}));

const byId = new Map<string, FestiveTheme>(FESTIVE_THEMES.map((t) => [t.id, t]));

export const isFestiveThemeId = (value: unknown): value is FestiveThemeId =>
  typeof value === "string" && byId.has(value);

/**
 * The image (and its alt text) to show for a promo or banner. A known theme
 * wins; a theme that has since left the registry falls back to the stored image.
 */
export const resolveBannerImage = (banner: {
  festiveTheme?: string | null;
  imageUrl?: string | null;
}): { imageUrl: string; imageAlt: string } => {
  const theme = banner.festiveTheme ? byId.get(banner.festiveTheme) : undefined;
  if (theme) return { imageUrl: theme.imagePath, imageAlt: theme.altText };
  return { imageUrl: banner.imageUrl || "", imageAlt: "" };
};
