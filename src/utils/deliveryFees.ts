/**
 * Delivery Fee Calculation Utilities
 * 
 * Calculates delivery fees based on restaurant area name.
 * Configuration:
 * - Palas Town: 10 GHS
 * - All other areas: 15 GHS
 */

// Constants
export const DELIVERY_FEE_PALAS_TOWN = 10;
export const DELIVERY_FEE_DEFAULT = 15;

/**
 * Calculate delivery fee based on restaurant area
 * @param areaName - Restaurant's area name
 * @returns Delivery fee in GHS
 */
export const calculateDeliveryFee = (areaName: string): number => {
    if (!areaName) {
        return DELIVERY_FEE_DEFAULT;
    }

    const normalizedArea = areaName.trim().toLowerCase();

    // Palas Town gets special rate
    if (normalizedArea === 'palas town') {
        return DELIVERY_FEE_PALAS_TOWN;
    }

    // All other areas get default rate
    return DELIVERY_FEE_DEFAULT;
};
