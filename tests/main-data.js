'use strict';

const assert = require('assert');
const path = require('path');
const app = path.resolve(process.argv[2] || 'dist/leks1107_main_data/source/javascript');
const vehicle = require(path.join(app, 'vehicle'));
const { createLive } = require(path.join(app, 'live'));
const { check } = require(path.join(app, 'kit/readonly-diag'));
const { identify, coolantStatus, applyCheckControl, applyCheckNames, checkWarnings, DME, EGS, BDC } = vehicle;

const n20 = 'WBA3A5C50EF000000';
const n55 = 'WBA3A9C50EF000000';
const x45e = '5UXTA6C00P9000000';
const x45eEu = 'WBATA610009000000';
const x40i = '5UXCR6C00L9000000';
const x40iEu = 'WBACR610009000000';

assert.equal(identify(x45e, x45e, '0F26E8', '0F21E0').gearbox, 'GA8P75HZ');
assert.equal(identify(x45eEu, x45eEu, '0F26E8', '0F21E0').model, 'X5 G05 xDrive45e');
assert.equal(identify(x40i, x40i, '0F26E8', '0F21D0').gearbox, 'GA8X51CZ');
assert.equal(identify(x40iEu, x40iEu, '0F26E8', '0F21D0').engine, 'B58B30M1');
const x30d = 'WBACV610009000000';
assert.deepEqual(identify(x30d, x30d, '0F2670', '0F21D0'), {
    model: 'X5 G05 xDrive30d', engine: 'B57D30O0', gearbox: '8HP76', tankCapacity: 80, coolant: null,
});
assert.equal(identify(x45e, x45e, '0F26E8', '0F21D0').gearbox, null);
assert.equal(identify(x45e, x40i, '0F26E8', '0F21D0').conflict, true);
assert.equal(identify('WBA00000000000000', null, '0F26E8', '0F21D0').model, null);
assert.equal(identify(n20, n20, '0F13F0', '0F14B0').coolant, null);
assert.equal(identify(n20, null, '0F1810', '0F14B0').coolant, null);
assert.equal(coolantStatus(5, 'signal', identify(x45e, x45e, '0F26E8', '0F21E0').coolant), null);
const p20 = identify(n20, n20, '0F1810', '0F14B0').coolant;
const p55 = identify(n55, n55, '0F13F0', '0F14B0').coolant;
assert.equal(coolantStatus(116, 'dme', p20), null);
assert.equal(coolantStatus(117, 'dme', p20), 'protection');
assert.equal(coolantStatus(122, 'dme', p20), 'emergency');
assert.equal(coolantStatus(122, 'dme', p55), 'protection');
assert.equal(coolantStatus(125, 'dme', p55), 'emergency');
assert.equal(coolantStatus(125, 'signal', p55), null);
assert.equal(coolantStatus(null, 'signal', null, 'hot'), 'hot');
assert.equal(vehicle.decodeVin([0x7F, 0x22, 0x31]), null);
assert.equal(vehicle.decodeVin([0x62, 0xF1, 0x90].concat(Array.from(Buffer.from('00000000000000000')))), null);

const active = new Map(), names = new Map();
applyCheckControl(active, [{ ccmId: 39, activeState: 'AKTIV', requestorDiagAddr: DME },
    { ccmId: 257, activeState: 0, requestorDiagAddr: DME }, { ccmId: 166, activeState: 0, requestorDiagAddr: BDC }]);
assert.deepEqual(checkWarnings(active, names), { engine: 'hot', gearbox: null });
applyCheckControl(active, { ccmId: 39, activeState: 'INAKTIV' });
assert.equal(checkWarnings(active, names).engine, 'hotWarning');
applyCheckControl(active, { basicList: [] });
assert.equal(checkWarnings(active, names).engine, null);
applyCheckNames(names, [{ cCIdentifier: 430, cCShortName: 'Transmission overheating warning' }]);
applyCheckControl(active, [{ ccmId: 430, activeState: 0, requestorDiagAddr: EGS }]);
assert.equal(checkWarnings(active, names).gearbox, 'hot');
applyCheckControl(active, [{ ccmId: 430, activeState: 0, requestorDiagAddr: DME }]);
assert.equal(checkWarnings(active, names).gearbox, null);
assert.throws(() => check(DME, 0x2E, [0xF1, 0x90], false), /read-only/);

async function checkLive() {
    const handlers = {}, calls = [], shut = [], cancelled = [];
    const mock = {
        ready: true,
        wake() {}, cancel() { cancelled.push(true); },
        read(target, id) {
            calls.push([target, 0x22, id]);
            const values = { [0xF190]: Array.from(Buffer.from(x45e)),
                [0xF150]: target === DME ? [0x0F, 0x26, 0xE8] : [0x0F, 0x21, 0xE0],
                [0x6000]: [116], [0x40A9]: [80, 0, 80] };
            return Promise.resolve(values[id] && [0x62, id >> 8, id & 255].concat(values[id]));
        },
        physical(target, service, parameters, timeout, accept) {
            calls.push([target, service, parameters[0]]);
            const result = [0x41, 0x42, 0x31, 0x38];
            assert(accept(result));
            return Promise.resolve(result);
        },
    };
    const signals = { watch(iface, instance, registered) {
        Object.assign(handlers, registered);
        return Promise.resolve({ shutdown() { shut.push(iface); } });
    } };
    const view = createLive({ signals, log: {} }, mock);
    await view.poll();
    assert.equal(calls.length, 0);
    view.show(true);
    await Promise.resolve();
    handlers.statusEngineTemperature({ temperatureEngineDrive: 53, temperatureEngineOilDrive: 54 });
    handlers.statusBattery2({ conditionBatteryChargingCondition: 72 });
    handlers.statusRangeTankStatus({ fluidLevelFuelTank: 38 });
    handlers.basicList([{ ccmId: 39, activeState: 'AKTIV', requestorDiagAddr: DME }]);
    assert.equal(view.data().coolantState, 'hot');
    await view.poll();
    const data = view.data();
    assert.equal(data.profile.model, 'X5 G05 xDrive45e');
    assert.equal(data.profile.gearbox, 'GA8P75HZ');
    assert.equal(data.coolant, 5);
    assert.equal(data.engineOil, 6);
    assert.equal(data.gearboxOil, 76);
    assert.equal(data.voltage, 12.6);
    assert.equal(data.batteryCapacity, 80);
    assert.equal(data.fuel, 38);
    assert.equal(data.tankCapacity, 69);
    assert(!JSON.stringify(data).includes(x45e));
    handlers.basicList([]);
    assert.equal(view.data().coolantState, null);
    handlers.statusEngineTemperature({ temperatureEngineDrive: 255, temperatureEngineOilDrive: 255 });
    assert.equal(view.data().coolant, null);
    const sent = calls.length;
    view.show(false);
    await view.poll();
    await Promise.resolve();
    handlers.basicList([{ ccmId: 39, activeState: 'AKTIV', requestorDiagAddr: DME }]);
    assert.deepEqual(view.data(), {});
    assert.equal(calls.length, sent);
    assert.equal(cancelled.length, 1);
    assert.equal(shut.length, 5);
    assert(calls.every(([, service]) => service === 0x22 || service === 0x01));
}

async function checkGearboxWithoutModel({ index, vin, request, reply, temperature }) {
    const calls = [];
    const link = {
        ready: true,
        wake() {},
        async read(target, id) {
            if (id === 0xF190 && vin) return [0x62, 0xF1, 0x90].concat(Array.from(Buffer.from(vin)));
            if (target !== EGS) return null;
            if (id === 0xF150) return [0x62, 0xF1, 0x50].concat(index);
            calls.push(id);
            return reply;
        },
    };
    const view = createLive({ signals: { watch() { return Promise.resolve(null); } }, log: {} }, link);
    view.show(true);
    await view.poll();
    assert.deepEqual(calls, request ? [request] : []);
    assert.equal(view.data().profile.model, null);
    assert.equal(view.data().tankCapacity, null);
    assert.equal(view.data().gearboxOil, temperature);
    assert.equal(view.data().gearboxState, null);
}

async function run() {
    await checkLive();
    const gszfbce = [0x0F, 0x25, 0xD0];
    const gszfb1 = [0x0F, 0x21, 0xD0];
    await checkGearboxWithoutModel({ index: gszfbce, request: 0x6000, reply: [0x62, 0x60, 0, 130], temperature: 90 });
    await checkGearboxWithoutModel({ index: [0x0F, 0x21, 0xE0], request: 0x6000,
        reply: [0x62, 0x60, 0, 116], temperature: 76 });
    await checkGearboxWithoutModel({ index: gszfb1, vin: 'WBA00000000000000', request: 0xDA12,
        reply: [0x62, 0xDA, 0x12, 0, 124], temperature: 76 });
    await checkGearboxWithoutModel({ index: gszfb1, request: 0xDA12, reply: [0x62, 0xDA, 0x12, 124], temperature: null });
    await checkGearboxWithoutModel({ index: gszfb1, request: 0xDA12, reply: [0x62, 0xDA, 0x12, 0xFF, 0xFF], temperature: null });
    await checkGearboxWithoutModel({ index: [0x0F, 0x01, 0x01], temperature: null });
    console.log('Main Data: identification, thresholds, Check Control, gearbox formats, live readings and read-only lifecycle passed.');
}

run()
    .catch((error) => { console.error(error); process.exitCode = 1; });
