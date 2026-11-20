import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculatePoolLevel, describePoolLevel } from '../../src/utils/loyalty.js';

describe('Loyalty Pooling Level Utility Tests (PRD D2, ADR-005)', () => {
    it('evaluates vehicle-level pooling for company fleets with road transport or haulage', () => {
        // String parameters
        assert.equal(calculatePoolLevel('company', 'road_transport'), 'vehicle');
        assert.equal(calculatePoolLevel('company', 'haulage'), 'vehicle');

        // Object parameters
        assert.equal(calculatePoolLevel({ ownerType: 'company' }, { usageCategory: 'road_transport' }), 'vehicle');
        assert.equal(calculatePoolLevel({ ownerType: 'company' }, { usageCategory: 'haulage' }), 'vehicle');
    });

    it('evaluates fleet-level pooling for individual-owned fleets regardless of vehicle usage', () => {
        assert.equal(calculatePoolLevel('individual', 'road_transport'), 'fleet');
        assert.equal(calculatePoolLevel('individual', 'haulage'), 'fleet');
        assert.equal(calculatePoolLevel('individual', 'other'), 'fleet');

        assert.equal(calculatePoolLevel({ ownerType: 'individual' }, { usageCategory: 'road_transport' }), 'fleet');
        assert.equal(calculatePoolLevel({ ownerType: 'individual' }, { usageCategory: 'haulage' }), 'fleet');
    });

    it('evaluates fleet-level pooling for company utility/other vehicles', () => {
        assert.equal(calculatePoolLevel('company', 'other'), 'fleet');
        assert.equal(calculatePoolLevel({ ownerType: 'company' }, { usageCategory: 'other' }), 'fleet');
    });

    it('returns human-readable descriptions for pooling levels', () => {
        assert.match(describePoolLevel('vehicle'), /Vehicle-Level Pooling/);
        assert.match(describePoolLevel('fleet'), /Fleet-Level Pooling/);
    });
});
