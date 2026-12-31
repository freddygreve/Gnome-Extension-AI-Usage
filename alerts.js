// SPDX-License-Identifier: GPL-2.0-or-later
// Compare successful samples only. Each provider keeps its own last result.
export function crossings(previous, current, threshold) {
    if (!previous)
        return [];
    const key = (group, w, i) => JSON.stringify([group.id, w.id ?? w.minutes ?? i]);
    const before = new Map();
    for (const group of previous.groups)
        group.windows.forEach((w, i) => before.set(key(group, w, i), w.remaining));
    const alerts = [];
    for (const group of current.groups) {
        group.windows.forEach((w, i) => {
            if (before.get(key(group, w, i)) >= threshold && w.remaining < threshold)
                alerts.push({group, w});
        });
    }
    return alerts;
}
