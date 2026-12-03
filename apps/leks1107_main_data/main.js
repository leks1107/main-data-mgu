'use strict';

const mgu = require('./kit/mgu');
const { getLanguage } = require('./kit/i18n');
const { ReadOnlyDiag } = require('./kit/readonly-diag');
const { createLive } = require('./live');
const { DME, identify, checkWarnings, coolantStatus } = require('./vehicle');

const demo = {
    charge: 72,
    batteryCapacity: 80,
    voltage: 12.6,
    fuel: 38,
};

const demoCases = new Map([
    ['cold', { coolant: 5, engineOil: 6, gearboxOil: 5 }],
    ['warm', { coolant: 91, engineOil: 97, gearboxOil: 76 }],
    ['hot', { coolant: 123, engineOil: 109, gearboxOil: 89, cc: 39 }],
    ['protection', { coolant: 119, engineOil: 104, gearboxOil: 89, f30: true }],
]);

function demoData(example) {
    const vin = example.f30 ? 'WBA3A5C50EF000000' : '5UXTA6C00P9000000';
    const profile = identify(vin, vin, example.f30 ? '0F1810' : '0F26E8', example.f30 ? '0F14B0' : '0F21E0');
    const check = checkWarnings(new Map(example.cc ? [[example.cc, DME]] : []), new Map());
    return Object.assign({}, demo, example, {
        profile, tankCapacity: profile.tankCapacity,
        coolantState: coolantStatus(example.coolant, 'dme', profile.coolant, check.engine),
    });
}

const colors = {
    background: '#0A0F16',
    panel: '#121B26',
    edge: '#253448',
    track: '#293749',
    text: '#F3F7FC',
    secondary: '#A8B9CE',
    blue: '#82D4FF',
    teal: '#76E3C5',
    caution: '#FFD477',
    hot: '#FF8A8D',
};

const ru = getLanguage() === 'ru';
const label = (english, russian) => ru ? russian : english;
const end = 454;
const available = Number.isFinite;
const number = (value) => available(value) ? String(value) : '--';
const temperatureStates = {
    protection: { text: label('BMW protection threshold', 'Порог защиты BMW'), color: colors.caution },
    emergency: { text: label('BMW emergency threshold', 'Аварийный порог BMW'), color: colors.caution },
    hotWarning: { text: 'Check Control', color: colors.caution },
    hot: { text: 'Check Control', color: colors.hot },
};

function text(cv, value, x, y, size, color, font, align) {
    return cv.text(value, x, y, size, color, { font, align, literal: true });
}

function panel(cv, x, y, width, title) {
    cv.roundRect(x, y, width, end - y, 15, colors.panel);
    cv.strokeRoundRect(x + 0.5, y + 0.5, width - 1, end - y - 1, 15, 1, colors.edge);
    text(cv, title, x + 26, y + 49, 29, colors.text, 'bold');
}

function hero(cv, x, y, value, unit) {
    const width = text(cv, number(value), x, y, 112, available(value) ? colors.text : colors.secondary, 'num');
    text(cv, unit, x + width + 10, y - 3, 43, colors.secondary, 'label');
}

function level(cv, x, y, width, percent, color) {
    cv.roundRect(x, y, width, 8, 4, colors.track);
    if (available(percent) && percent > 0) cv.roundRect(x, y, Math.round(width * Math.min(100, percent) / 100), 8, 4, color);
}

function row(cv, x, right, y, name, value, color, size) {
    text(cv, name, x, y, 25, colors.secondary, 'label');
    text(cv, value, right, y, size || 29, color || colors.text, 'bold', 'right');
}

function temperature(cv, y, name, value, state) {
    text(cv, name, 966, state ? y - 10 : y, 28, colors.secondary, 'label');
    if (state) text(cv, state.text, 966, y + 17, 20, state.color, 'label');
    text(cv, number(value), 1478, y, 59, state ? state.color : available(value) ? colors.text : colors.secondary, 'num', 'right');
    text(cv, '°C', 1491, y - 1, 28, colors.secondary, 'label');
}

function draw(cv, data, demoMode) {
    cv.clear(colors.background);

    // On the GPU canvas the host supplies the title in its own header.
    const top = cv.chrome ? 68 : 113;
    if (!cv.chrome) text(cv, 'Main Data', 40, 76, 51, colors.text, 'bold');

    const heroY = Math.round(top + (end - top) * 0.54);
    const remaining = available(data.batteryCapacity) && available(data.charge)
        ? '~' + Math.round(data.batteryCapacity * data.charge / 100) + ' / ' + data.batteryCapacity + ' ' + label('Ah', 'А·ч')
        : '--';
    const fuelPercent = available(data.fuel) && data.tankCapacity > 0 && data.fuel <= data.tankCapacity
        ? Math.round(data.fuel / data.tankCapacity * 100) : null;
    const volts = available(data.voltage) ? data.voltage.toFixed(1) : null;
    const voltage = volts === null ? '--' : ru ? volts.replace('.', ',') + ' В' : volts + ' V';

    panel(cv, 40, top, 460, label('12 V battery', 'Аккумулятор 12 В'));
    hero(cv, 66, heroY, data.charge, '%');
    level(cv, 66, heroY + 27, 408, data.charge, colors.blue);
    row(cv, 66, 474, 375, label('Charge left', 'Остаток заряда'), remaining);
    cv.fillRect(66, 391, 408, 1, colors.edge);
    row(cv, 66, 474, 425, label('Voltage', 'Напряжение'), voltage, volts === null ? colors.secondary : colors.blue, 37);

    panel(cv, 518, top, 404, label('Fuel', 'Топливо'));
    hero(cv, 544, heroY, data.fuel, label('L', 'л'));
    level(cv, 544, heroY + 27, 352, fuelPercent, colors.teal);
    row(cv, 544, 896, 375, label('Tank level', 'Заполнение'), available(fuelPercent) ? fuelPercent + ' %' : '--');
    cv.fillRect(544, 391, 352, 1, colors.edge);
    row(cv, 544, 896, 425, label('Tank capacity', 'Объём бака'),
        available(data.tankCapacity) ? data.tankCapacity + ' ' + label('L', 'л') : '--');

    panel(cv, 940, top, 620, label('Temperatures', 'Температуры'));
    const firstTemp = Math.round(top + (end - top) * 0.37);
    const secondTemp = Math.round((firstTemp + 421) / 2);
    const coolant = temperatureStates[data.coolantState];
    const gearbox = temperatureStates[data.gearboxState];
    temperature(cv, firstTemp, label('Coolant', 'Охлаждающая жидкость'), data.coolant, coolant);
    cv.fillRect(966, firstTemp + 32, 568, 1, colors.edge);
    temperature(cv, secondTemp, label('Engine oil', 'Масло двигателя'), data.engineOil);
    cv.fillRect(966, secondTemp + 32, 568, 1, colors.edge);
    temperature(cv, 421, label('Transmission oil', 'Масло АКПП'), data.gearboxOil, gearbox);

    const profile = data.profile || {};
    const model = profile.conflict ? label('VIN mismatch', 'VIN в блоках различаются') : profile.model ||
        (data.pendingIdentity ? label('Identifying vehicle…', 'Определение автомобиля…') : label('Vehicle not identified', 'Модификация не подтверждена'));
    const details = [model, profile.engine, profile.gearbox].filter(Boolean).join('  ·  ');
    text(cv, details, 40, 490, 23, colors.secondary, 'label');
    const alerts = [];
    if (data.coolantState === 'hot') alerts.push(label('Engine overheating', 'Перегрев двигателя'));
    if (data.gearboxState === 'hot') alerts.push(label('Transmission overheating', 'Перегрев АКПП'));
    if (data.coolantState === 'hotWarning') alerts.push(label('Engine temperature high', 'Высокая температура двигателя'));
    if (data.gearboxState === 'hotWarning') alerts.push(label('Transmission temperature high', 'Высокая температура АКПП'));
    if (alerts.length) text(cv, alerts.join('  ·  '), 1380, 490, 23,
        data.coolantState === 'hot' || data.gearboxState === 'hot' ? colors.hot : colors.caution, 'bold', 'right');
    if (demoMode) text(cv, label('Demo data', 'Демоданные'), 1560, 490, 23, colors.secondary, 'label', 'right');
}

mgu.run({
    start(ctx) {
        const example = demoCases.get(process.env.MAIN_DATA_DEMO_SCENARIO);
        const sample = example ? demoData(example) : null;
        const live = sample ? null : createLive(ctx, new ReadOnlyDiag(ctx.signals, ctx.log));
        if (live) {
            ctx.ui.onVisible((name, visible) => { if (name === 'MAIN') live.show(visible); });
            if (ctx.ui.isVisible('MAIN')) live.show(true);
        }
        function render() {
            const cv = ctx.canvas(1600, 520);
            if (live) live.poll().catch(() => ctx.log.warn('Main Data: diagnostic read failed'));
            draw(cv, sample || live.data(), !!sample);
            return ctx.ui.image('MAIN_GFX', cv);
        }

        ctx.loop('MAIN', 2, render);
        return render();
    },
});
