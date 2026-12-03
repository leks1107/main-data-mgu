'use strict';

const { DME, EGS, BDC, fromDid, fromPid, decodeVin, decodeIndex, identify,
    applyCheckControl, applyCheckNames, checkWarnings, coolantStatus } = require('./vehicle');

const VEHICLE = 'de.bmw.infotainment.vehicle.CDS';
const CLUSTER = 'de.bmw.infotainment.KombiIF';
const CHECK = 'de.bmw.infotainment.checkcontrol.CheckControlMaster';
const CHECK_NAMES = 'de.bmw.infotainment.KombiInterface_2';
const BASIC = 'de.bmw.infrastructure.analytics.BasicDataSet';
const POLL = 6000;
const FRESH = 20000;

const finite = (n, min, max) => Number.isFinite(n) && n >= min && n <= max ? n : null;
const temp = (raw) => finite(raw, 0, 254) === null ? null : raw - 48;
const voltage = (data) => data && data.length === 2 ? finite(data.readUInt16BE(0) / 1000, 5, 18) : null;
const gearboxOil6000 = { id: 0x6000, length: 1, decode: (data) => finite(data[0] - 40, -40, 160) };
const gearboxOilFormats = new Map([
    ['0F25D0', gearboxOil6000], // GSZFBCE
    ['0F21E0', gearboxOil6000], // GSZFBHY1
    ['0F21D0', { id: 0xDA12, length: 2, decode: (data) => finite(data.readInt16BE(0) - 48, -48, 205) }], // GSZFB1
]);

function createLive(ctx, link) {
    let session = null;
    let busy = false;

    function show(on) {
        if (!on) {
            const previous = session;
            session = null;
            if (previous) {
                link.cancel();
                previous.watches.forEach((watch) => watch.then((w) => w && w.shutdown && w.shutdown()).catch(() => {}));
            }
            return;
        }
        if (session) return;
        const s = { values: {}, active: new Map(), names: new Map(), profile: null, ids: {},
            pendingIdentity: true, nextIdentity: 0, attempts: 0, next: 0, watches: [] };
        session = s;
        link.wake();

        const put = (key, value) => { s.values[key] = { value, at: Date.now() }; };
        function watch(iface, handlers) {
            const guarded = {};
            Object.keys(handlers).forEach((key) => {
                guarded[key] = (value) => { if (session === s) handlers[key](value || {}); };
            });
            s.watches.push(Promise.resolve().then(() => session === s &&
                ctx.signals.watch(iface, '1', guarded, ctx.log, { pollMs: 5000 })).catch(() => null));
        }

        watch(VEHICLE, {
            statusEngineTemperature: (v) => { put('coolantSignal', temp(v.temperatureEngineDrive)); put('oil', temp(v.temperatureEngineOilDrive)); },
            statusBattery2: (v) => put('charge', finite(v.conditionBatteryChargingCondition, 0, 100)),
        });
        watch(CLUSTER, { statusRangeTankStatus: (v) => put('fuel', finite(v.fluidLevelFuelTank, 0, 254)) });
        watch(BASIC, { basicDataSet: (v) => {
            const reading = temp(v.valueTemperatureTransmissionOil);
            if (reading === null) { put('gearboxSignal', null); return; }
            // Some variants emit a fixed placeholder. Wait for a change before using this source.
            if (s.firstGearbox === undefined) s.firstGearbox = reading;
            if (reading !== s.firstGearbox) s.gearboxSignalMoved = true;
            if (s.gearboxSignalMoved) put('gearboxSignal', reading);
        } });
        watch(CHECK, { basicList: (v) => applyCheckControl(s.active, v) });
        const names = (v) => applyCheckNames(s.names, v);
        watch(CHECK_NAMES, { ccList: names, newCCMessage: names });
    }

    async function poll() {
        const s = session;
        const now = Date.now();
        if (!s || busy || now < s.next) return;
        s.next = now + POLL;
        busy = true;

        const did = (target, id) => session === s ? link.read(target, id).catch(() => null) : Promise.resolve(null);
        const obd = (pid) => session === s ? link.physical(DME, 0x01, [pid], 1500,
            (reply) => (reply[0] === 0x41 && reply[1] === pid) || (reply[0] === 0x7F && reply[1] === 0x01)).catch(() => null) : Promise.resolve(null);
        const set = (key, value) => {
            if (session === s && value !== null) s.values[key] = { value, at: Date.now() };
        };

        try {
            if (!link.ready) await link.init();
            if (!link.ready || session !== s) { s.pendingIdentity = false; return; }
            if (s.attempts < 3 && now >= s.nextIdentity) {
                const ids = s.ids;
                s.attempts++;
                s.nextIdentity = now + 20000;
                if (!ids.engineVin) ids.engineVin = decodeVin(await did(DME, 0xF190));
                if (!ids.bodyVin) ids.bodyVin = decodeVin(await did(BDC, 0xF190));
                if (!ids.engineIndex) ids.engineIndex = decodeIndex(await did(DME, 0xF150));
                if (!ids.gearboxIndex) ids.gearboxIndex = decodeIndex(await did(EGS, 0xF150));
                s.profile = identify(ids.bodyVin, ids.engineVin, ids.engineIndex, ids.gearboxIndex);
                s.pendingIdentity = false;
                if (ids.engineVin && ids.bodyVin && ids.engineIndex && ids.gearboxIndex) s.attempts = 3;
            }

            if (s.profile && s.profile.coolant) {
                const raw = fromPid(await obd(0x05), 0x05);
                set('coolantDme', raw && raw.length === 1 ? finite(raw[0] - 40, -40, 155) : null);
            }

            const gearboxOilFormat = gearboxOilFormats.get(s.ids.gearboxIndex) ||
                (s.profile && s.profile.gearbox ? gearboxOil6000 : null);
            if (gearboxOilFormat) {
                const reading = fromDid(await did(EGS, gearboxOilFormat.id), gearboxOilFormat.id);
                if (reading && reading.length === gearboxOilFormat.length) {
                    set('gearboxDiagnostic', gearboxOilFormat.decode(reading));
                }
            }

            if (s.ids.engineIndex) {
                const volts = voltage(fromDid(await did(DME, 0xF442), 0xF442));
                set('voltage', volts === null ? voltage(fromPid(await obd(0x42), 0x42)) : volts);
                if (s.profile && s.profile.engine && !s.values.capacity && (s.capacityAttempts || 0) < 2) {
                    s.capacityAttempts = (s.capacityAttempts || 0) + 1;
                    const capacity = fromDid(await did(DME, 0x40A9), 0x40A9);
                    set('capacity', capacity && capacity.length ? finite(capacity[0], 10, 250) : null);
                }
            }
        } finally {
            busy = false;
        }
    }

    function data() {
        if (!session) return {};
        const s = session;
        const now = Date.now();
        const get = (key) => {
            const r = s.values[key];
            return r && (key === 'capacity' || now - r.at < FRESH) ? r.value : null;
        };
        const profile = s.profile || {};
        const cc = checkWarnings(s.active, s.names);
        const dmeCoolant = get('coolantDme');
        const coolant = dmeCoolant === null ? get('coolantSignal') : dmeCoolant;
        const egsOil = get('gearboxDiagnostic');
        return {
            profile, pendingIdentity: s.pendingIdentity,
            charge: get('charge'), batteryCapacity: get('capacity'), voltage: get('voltage'),
            fuel: get('fuel'), tankCapacity: profile.tankCapacity,
            coolant, engineOil: get('oil'), gearboxOil: egsOil === null ? get('gearboxSignal') : egsOil,
            coolantState: coolantStatus(coolant, dmeCoolant === null ? 'signal' : 'dme', profile.coolant, cc.engine),
            gearboxState: cc.gearbox,
        };
    }

    return { show, poll, data };
}

module.exports = { createLive };
