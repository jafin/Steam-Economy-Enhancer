// Steam's currency table and formatter, for pages that no longer define them.
//
// The legacy pages get these from Steam's global.js. The redesigned market page does not load
// that file, so g_rgCurrencyData, GetCurrencyCode and v_currencyformat are all undefined there.
// The adapter uses Steam's own functions whenever the page has them and falls back to these.
//
// The table is copied unchanged from https://community.akamai.steamstatic.com/public/javascript/global.js,
// captured 2026-11-28. The two functions are ports of Steam's, with the same semantics.

export interface CurrencyData {
    strCode: string;
    eCurrencyCode: number;
    strSymbol: string;
    bSymbolIsPrefix: boolean;
    bWholeUnitsOnly: boolean;
    strDecimalSymbol: string;
    strThousandsSeparator: string;
    strSymbolAndNumberSeparator: string;
}

export const g_rgCurrencyData: Record<string, CurrencyData> = {
    USD: {
        strCode: 'USD',
        eCurrencyCode: 1,
        strSymbol: '$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
    GBP: {
        strCode: 'GBP',
        eCurrencyCode: 2,
        strSymbol: '£',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
    EUR: {
        strCode: 'EUR',
        eCurrencyCode: 3,
        strSymbol: '€',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: ',',
        strThousandsSeparator: ' ',
        strSymbolAndNumberSeparator: '',
    },
    CHF: {
        strCode: 'CHF',
        eCurrencyCode: 4,
        strSymbol: 'CHF',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ' ',
        strSymbolAndNumberSeparator: ' ',
    },
    RUB: {
        strCode: 'RUB',
        eCurrencyCode: 5,
        strSymbol: 'руб.',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: true,
        strDecimalSymbol: ',',
        strThousandsSeparator: '',
        strSymbolAndNumberSeparator: ' ',
    },
    BRL: {
        strCode: 'BRL',
        eCurrencyCode: 7,
        strSymbol: 'R$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: ',',
        strThousandsSeparator: '.',
        strSymbolAndNumberSeparator: ' ',
    },
    JPY: {
        strCode: 'JPY',
        eCurrencyCode: 8,
        strSymbol: '¥',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: true,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    NOK: {
        strCode: 'NOK',
        eCurrencyCode: 9,
        strSymbol: 'kr',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: ',',
        strThousandsSeparator: '.',
        strSymbolAndNumberSeparator: ' ',
    },
    IDR: {
        strCode: 'IDR',
        eCurrencyCode: 10,
        strSymbol: 'Rp',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: true,
        strDecimalSymbol: '.',
        strThousandsSeparator: ' ',
        strSymbolAndNumberSeparator: ' ',
    },
    MYR: {
        strCode: 'MYR',
        eCurrencyCode: 11,
        strSymbol: 'RM',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
    PHP: {
        strCode: 'PHP',
        eCurrencyCode: 12,
        strSymbol: 'P',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
    SGD: {
        strCode: 'SGD',
        eCurrencyCode: 13,
        strSymbol: 'S$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
    THB: {
        strCode: 'THB',
        eCurrencyCode: 14,
        strSymbol: '฿',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
    VND: {
        strCode: 'VND',
        eCurrencyCode: 15,
        strSymbol: '₫',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: true,
        strDecimalSymbol: ',',
        strThousandsSeparator: '.',
        strSymbolAndNumberSeparator: '',
    },
    KRW: {
        strCode: 'KRW',
        eCurrencyCode: 16,
        strSymbol: '₩',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: true,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    TRY: {
        strCode: 'TRY',
        eCurrencyCode: 17,
        strSymbol: 'TL',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: ',',
        strThousandsSeparator: '.',
        strSymbolAndNumberSeparator: ' ',
    },
    UAH: {
        strCode: 'UAH',
        eCurrencyCode: 18,
        strSymbol: '₴',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: true,
        strDecimalSymbol: ',',
        strThousandsSeparator: ' ',
        strSymbolAndNumberSeparator: '',
    },
    MXN: {
        strCode: 'MXN',
        eCurrencyCode: 19,
        strSymbol: 'Mex$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    CAD: {
        strCode: 'CAD',
        eCurrencyCode: 20,
        strSymbol: 'CDN$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    AUD: {
        strCode: 'AUD',
        eCurrencyCode: 21,
        strSymbol: 'A$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    NZD: {
        strCode: 'NZD',
        eCurrencyCode: 22,
        strSymbol: 'NZ$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    PLN: {
        strCode: 'PLN',
        eCurrencyCode: 6,
        strSymbol: 'zł',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: ',',
        strThousandsSeparator: ' ',
        strSymbolAndNumberSeparator: ' ',
    },
    CNY: {
        strCode: 'CNY',
        eCurrencyCode: 23,
        strSymbol: '¥',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    INR: {
        strCode: 'INR',
        eCurrencyCode: 24,
        strSymbol: '₹',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: true,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    CLP: {
        strCode: 'CLP',
        eCurrencyCode: 25,
        strSymbol: 'CLP$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: true,
        strDecimalSymbol: ',',
        strThousandsSeparator: '.',
        strSymbolAndNumberSeparator: ' ',
    },
    PEN: {
        strCode: 'PEN',
        eCurrencyCode: 26,
        strSymbol: 'S/.',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
    COP: {
        strCode: 'COP',
        eCurrencyCode: 27,
        strSymbol: 'COL$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: true,
        strDecimalSymbol: ',',
        strThousandsSeparator: '.',
        strSymbolAndNumberSeparator: ' ',
    },
    ZAR: {
        strCode: 'ZAR',
        eCurrencyCode: 28,
        strSymbol: 'R',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ' ',
        strSymbolAndNumberSeparator: ' ',
    },
    HKD: {
        strCode: 'HKD',
        eCurrencyCode: 29,
        strSymbol: 'HK$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    TWD: {
        strCode: 'TWD',
        eCurrencyCode: 30,
        strSymbol: 'NT$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: true,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    SAR: {
        strCode: 'SAR',
        eCurrencyCode: 31,
        strSymbol: 'SR',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    AED: {
        strCode: 'AED',
        eCurrencyCode: 32,
        strSymbol: 'AED',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    SEK: {
        strCode: 'SEK',
        eCurrencyCode: 33,
        strSymbol: 'kr',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    ARS: {
        strCode: 'ARS',
        eCurrencyCode: 34,
        strSymbol: 'ARS$',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: ',',
        strThousandsSeparator: '.',
        strSymbolAndNumberSeparator: ' ',
    },
    ILS: {
        strCode: 'ILS',
        eCurrencyCode: 35,
        strSymbol: '₪',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
    BYN: {
        strCode: 'BYN',
        eCurrencyCode: 36,
        strSymbol: 'Br',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
    KZT: {
        strCode: 'KZT',
        eCurrencyCode: 37,
        strSymbol: '₸',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: true,
        strDecimalSymbol: ',',
        strThousandsSeparator: ' ',
        strSymbolAndNumberSeparator: '',
    },
    KWD: {
        strCode: 'KWD',
        eCurrencyCode: 38,
        strSymbol: 'KD',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    QAR: {
        strCode: 'QAR',
        eCurrencyCode: 39,
        strSymbol: 'QR',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    CRC: {
        strCode: 'CRC',
        eCurrencyCode: 40,
        strSymbol: '₡',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: true,
        strDecimalSymbol: ',',
        strThousandsSeparator: '.',
        strSymbolAndNumberSeparator: '',
    },
    UYU: {
        strCode: 'UYU',
        eCurrencyCode: 41,
        strSymbol: '$U',
        bSymbolIsPrefix: true,
        bWholeUnitsOnly: true,
        strDecimalSymbol: ',',
        strThousandsSeparator: '.',
        strSymbolAndNumberSeparator: '',
    },
    BGN: {
        strCode: 'BGN',
        eCurrencyCode: 42,
        strSymbol: 'лв',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    HRK: {
        strCode: 'HRK',
        eCurrencyCode: 43,
        strSymbol: 'kn',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    CZK: {
        strCode: 'CZK',
        eCurrencyCode: 44,
        strSymbol: 'Kč',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    DKK: {
        strCode: 'DKK',
        eCurrencyCode: 45,
        strSymbol: 'kr.',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    HUF: {
        strCode: 'HUF',
        eCurrencyCode: 46,
        strSymbol: 'Ft',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    RON: {
        strCode: 'RON',
        eCurrencyCode: 47,
        strSymbol: 'lei',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: false,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: ' ',
    },
    RMB: {
        strCode: 'RMB',
        eCurrencyCode: 9000,
        strSymbol: '刀币',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: true,
        strDecimalSymbol: '.',
        strThousandsSeparator: '',
        strSymbolAndNumberSeparator: ' ',
    },
    NXP: {
        strCode: 'NXP',
        eCurrencyCode: 9001,
        strSymbol: '원',
        bSymbolIsPrefix: false,
        bWholeUnitsOnly: true,
        strDecimalSymbol: '.',
        strThousandsSeparator: ',',
        strSymbolAndNumberSeparator: '',
    },
};

export function getCurrencyCode(currencyId: number): string {
    for (const code in g_rgCurrencyData) {
        if (g_rgCurrencyData[code].eCurrencyCode == currencyId) {
            return code;
        }
    }

    return 'Unknown';
}

// RUB is excluded from whole units even though the table marks it so: Steam's own
// IsCurrencyWholeUnits does the same, and RUB prices keep their ",00".
function isCurrencyWholeUnits(currencyCode: string): boolean {
    const data = g_rgCurrencyData[currencyCode];

    return !!data && data.bWholeUnitsOnly && currencyCode != 'RUB';
}

export function formatCurrency(
    valueInCents: number,
    currencyCode: string,
    countryCode?: string,
): string {
    let currencyFormat = (valueInCents / 100).toFixed(2);
    const currencyData = g_rgCurrencyData[currencyCode];

    if (!currencyData) {
        return `${currencyFormat} ${currencyCode}`;
    }

    if (isCurrencyWholeUnits(currencyCode)) {
        currencyFormat = currencyFormat.replace('.00', '');
    }

    if (currencyData.strDecimalSymbol != '.') {
        currencyFormat = currencyFormat.replace('.', currencyData.strDecimalSymbol);
    }

    const currencyReturn = currencyData.bSymbolIsPrefix
        ? currencyData.strSymbol + currencyData.strSymbolAndNumberSeparator + currencyFormat
        : currencyFormat + currencyData.strSymbolAndNumberSeparator + currencyData.strSymbol;

    if (currencyCode == 'USD' && typeof countryCode != 'undefined' && countryCode != 'US') {
        return `${currencyReturn} USD`;
    }

    if (currencyCode == 'EUR') {
        return currencyReturn.replace(',00', ',--');
    }

    return currencyReturn;
}
