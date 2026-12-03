# Main Data 0.3.1

Одноэкранное приложение для iDrive 7. На автомобиле оно читает штатные показания и диагностическую идентификацию. VIN сравнивается по ответам кузовного блока и блока двигателя, когда ответили оба. VIN остаётся в памяти приложения. При расхождении VIN экран показывает сообщение о несовпадении.

## Установка в MGU Store

1. В MGU Store откройте **Settings → Add source** и введите `leks1107/main-data-mgu`.
2. Выберите ветку **main**.
3. Откройте **Main Data** и нажмите **Install**.

MGU Store собирает русскоязычный пакет на головном устройстве из исходников этой ветки. Версию 0.3.0 запустили на реальной BMW. Чтение температуры АКПП в 0.3.1 проверено на имитации ответов блоков. [Формат источника MGU Store](https://github.com/robertnisipeanu/mgu-store/blob/main/docs/PUBLISHING.md#3-repo-tree)

## Показания на экране

- **Топливо.** Остаток в литрах приходит от автомобиля. Полный объём берётся из каталога распознанной модификации. Процент рассчитывается как доля от этого объёма. Если объём не определён, экран показывает доступные литры и прочерки вместо процента и объёма.
- **Аккумулятор 12 В.** Заряд в процентах и напряжение читаются с автомобиля. Если блок отдаёт зарегистрированную ёмкость, экран показывает её и оценку остатка в А·ч.
- **Температуры.** Охлаждающая жидкость, моторное масло и масло АКПП выводятся по доступным сигналам автомобиля. При отсутствии показания в его поле отображается прочерк.
- **Масло АКПП в 0.3.1.** Для ZF 8HP с блоками GSZFBCE, GSZFBHY1 и GSZFB1 формат диагностического ответа выбирается по индексу блока коробки. Эти показания доступны и при неопределённой модели автомобиля, если блок отвечает в ожидаемом формате. Для GSZFB1 используется отдельное описание ответа из опубликованного диагностического каталога. [GSZFBCE и GSZFBHY1](https://github.com/cauliflowermossgrape/idrive7-apps/blob/4cc115c/apps/zf8hp/README.md) · [GSZFB1](https://github.com/strulock/m550-analyzer/blob/e312407d4695e96a2ec676b2ac98de7762d2c475/src/n63read/data/GSZFB1_measurements.csv)

## Распознавание

| Модификация | VIN-варианты в каталоге | Заводская конфигурация |
|---|---|---|
| X5 G05 xDrive40i | `5UXCR6C0`, модельные годы 2020–2023. Европейский `WBACR61` | B58B30M1 · GA8X51CZ |
| X5 G05 xDrive45e | `5UXTA6C0`, модельные годы 2021–2023. Европейский `WBATA61` | B58B30M1 · GA8P75HZ |
| X5 G05 xDrive30d | Европейский `WBACV61` | B57D30O0 · 8HP76 |
| 328i / 335i F30 | `WBA3A5C5` / `WBA3A9C5`, модельный год 2014 | N20B20O0 / N55B30M0 · GA8HP45Z при ответе совместимого EGS |

Название модификации берётся из локального каталога VIN. Двигатель и заводское обозначение коробки выводятся, когда диагностический индекс соответствующего блока согласуется с модификацией. Совпадение подтверждает диагностическое семейство блока. Профили F30 применимы при наличии совместимой среды iDrive 7 и доступного диагностического транспорта. Совместимость со штатным головным устройством F30 отдельно не проверялась.

## Источники идентификации

[VIN BMW для США](https://vpic.nhtsa.dot.gov/mid/home/displayfile/5a79178d-96a1-47b3-aa01-9578a64dade9#page=2) · [VIN-каталог NHTSA](https://vpic.nhtsa.dot.gov/api/) · [Техданные BMW X5 40i и 45e](https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST2005%20G05%20PHEV%20Complete%20Vehicle.pdf#page=13) · [Техданные BMW X5 30d](https://www.press.bmwgroup.com/united-kingdom/article/attachment/T0281830EN_GB/419908#page=1) · Европейские типы [CR61](https://typenscheinschweiz.ch/typenschein/auto/1BV737), [TA61](https://typenscheinschweiz.ch/pdf/auto/ABA785), [CV61](https://typenscheinschweiz.ch/pdf/auto/1BP761) · [Силовые агрегаты F30](https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST1113%20F30%20Complete%20Vehicle.pdf#page=48) · [Диагностические индексы Live Data](https://github.com/cauliflowermossgrape/idrive7-apps/blob/4cc115c/apps/live_data/builtin/sgbd_index.json).

## Температуры

- Для ОЖ с диагностическим показанием блока N20 действуют пороги 117 / 122 °C, для N55 — 117 / 125 °C. Экран подписывает этапы защиты BMW. Штатный Check Control имеет приоритет над численным порогом. [N20](https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST1111%20N20%20Engine.pdf#page=105) · [N55](https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST916%20N55%20Engine.pdf#page=93)
- ОЖ без подтверждённого профиля и показания масла без подтверждённого порога для используемого сигнала нейтральны. Например, опубликованные BMW пороги масла N20 относятся к датчику в основной масляной магистрали. Источник штатного показания iDrive для этого применения не установлен. Температуры открытия термостатов не используются как пороги предупреждений.
- Check Control 257 показывает высокую температуру двигателя, 39 — перегрев. Для АКПП учитываются подтверждённые сообщения 104 и 105 от блока коробки и распознанные названия её активных предупреждений на русском, английском и немецком. При поступлении пустого штатного списка или снятии сообщения предупреждение убирается. [Бюллетень BMW по двигателю](https://static.nhtsa.gov/odi/tsbs/2019/MC-10163027-9999.pdf#page=1) · [Учебное руководство BMW по Check Control коробки](https://bmwtechinfo.bmwgroup.com/tech_training_manual/ST813%20M%20DCT%20Drivelogic.pdf#page=53)

## Предпросмотр

Из корня этого репозитория выполните:

```sh
python3 kit/tools/build.py --preview-only leks1107_main_data
mkdir -p preview
MAIN_DATA_DEMO_SCENARIO=cold node kit/tools/preview.js dist/leks1107_main_data preview/cold render
MAIN_DATA_DEMO_SCENARIO=hot node kit/tools/preview.js dist/leks1107_main_data preview/hot render
MAIN_DATA_DEMO_SCENARIO=protection node kit/tools/preview.js dist/leks1107_main_data preview/protection render
node tests/main-data.js
```

Для сценария без демоданных запустите `preview.js` без `MAIN_DATA_DEMO_SCENARIO`. На компьютере без связи с BMW в полях будут прочерки.

## Компоненты сборки

Каталог `kit/` основан на [idrive7-apps, коммит `4cc115c`](https://github.com/cauliflowermossgrape/idrive7-apps/tree/4cc115c941c9ae4a844d71162155b63729c057b9). Сборка адаптирована под формат пакета MGU Store. Лицензия комплекта находится в [kit/runtime/LICENSE](kit/runtime/LICENSE), лицензии шрифтов в [kit/runtime/fonts](kit/runtime/fonts). BMW SDK при установке предоставляется MGU Store.
