// Reading Steam's JSON at the boundary.
//
// Steam's responses are untyped and loosely typed at once: a number arrives as a number or as a
// string, and a missing field is simply absent. The boundary parsers (market/myListings.ts,
// market/inventory.ts) read every field through these, so a value that is not what it should
// be is a parse failure there instead of a wrong number downstream.

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Steam sends numbers as strings. Anything that is not a finite number is a parse failure.
export function toNumber(value: unknown): number | null {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : null;
    }

    if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Number(value);

        return Number.isFinite(parsed) ? parsed : null;
    }

    return null;
}

export function toText(value: unknown): string | null {
    if (typeof value === 'string' && value !== '') {
        return value;
    }

    return typeof value === 'number' ? String(value) : null;
}
