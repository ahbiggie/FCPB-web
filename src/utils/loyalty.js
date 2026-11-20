/**
 * Evaluates the loyalty pooling level for a fleet and vehicle (PRD D2, ADR-005).
 * - Commercial road-transport and haulage vehicles of company fleets pool per vehicle ('vehicle').
 * - Individual-owned fleets and all other vehicles pool at the fleet level ('fleet').
 *
 * @param {string|object} fleet - Fleet object with ownerType, or string ownerType
 * @param {string|object} vehicle - Vehicle object with usageCategory, or string usageCategory
 * @returns {'vehicle' | 'fleet'}
 */
export function calculatePoolLevel(fleet, vehicle) {
    const ownerType = typeof fleet === 'object' && fleet !== null ? fleet.ownerType : fleet;
    const usageCategory = typeof vehicle === 'object' && vehicle !== null ? vehicle.usageCategory : vehicle;

    if (ownerType === 'company') {
        if (usageCategory === 'road_transport' || usageCategory === 'haulage') {
            return 'vehicle';
        }
    }

    return 'fleet';
}

/**
 * Returns human-readable description for loyalty pooling level.
 * @param {'vehicle' | 'fleet'} poolLevel
 * @returns {string}
 */
export function describePoolLevel(poolLevel) {
    if (poolLevel === 'vehicle') {
        return 'Vehicle-Level Pooling (Each vehicle earns and redeems reward vouchers independently)';
    }
    return 'Fleet-Level Pooling (All vehicles earn litres into a shared fleet balance)';
}

export default {
    calculatePoolLevel,
    describePoolLevel,
};
