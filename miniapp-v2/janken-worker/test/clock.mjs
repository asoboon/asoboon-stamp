import assert from 'node:assert/strict';import {jstDate,msToMidnight} from '../public/clock.js';
const one=Date.parse('2026-12-26T14:59:59.500Z'),two=Date.parse('2026-12-26T15:00:00.000Z');assert.equal(jstDate(one),'2026-12-26');assert.equal(msToMidnight(one),500);assert.equal(jstDate(two),'2026-12-27');assert.equal(msToMidnight(two),86400000);console.log('PASS JST rollover boundary');
