// SPDX-License-Identifier: GPL-2.0-or-later
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import GLib from 'gi://GLib';

export const locale = GLib.get_language_names().map(name => name.split(/[.@]/)[0].replace('_', '-'))
    .find(name => /^(de|es|fr|it|en)(-[A-Z]{2})?$/.test(name)) ?? 'en';

export function level(value, {critical, warning}) {
    return value <= critical ? 'critical' : value <= warning ? 'warning' : 'good';
}

const percentFormat = new Intl.NumberFormat(locale, {style: 'percent', maximumFractionDigits: 1});
export const percent = value => percentFormat.format(value / 100);
const relative = new Intl.RelativeTimeFormat(locale, {style: 'short'});
export const ageText = minutes => minutes ? relative.format(-minutes, 'minute') : _('just now');

function unit(value, name, unitDisplay = 'short') {
    return value.toLocaleString(locale, {style: 'unit', unit: name, unitDisplay});
}

export function duration(minutes) {
    if (!(minutes > 0))
        return _('Time window');
    if (minutes === 10080)
        return _('Weekly');
    if (minutes === 1440)
        return _('Daily');
    if (minutes % 1440 === 0)
        return unit(minutes / 1440, 'day', 'long');
    if (minutes % 60 === 0)
        return unit(minutes / 60, 'hour', 'long');
    return unit(minutes, 'minute');
}

export function resetText(reset, now) {
    if (!Number.isSafeInteger(reset) || reset <= 0 || reset > 8640000000000)
        return _('Reset time unknown');
    const minutes = Math.ceil((reset - now) / 60);
    if (minutes <= 0)
        return _('Reset due · Waiting for update');
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes / 60) % 24;
    const parts = [];
    if (days)
        parts.push(unit(days, 'day'));
    if (hours)
        parts.push(unit(hours, 'hour'));
    if (!days && minutes % 60)
        parts.push(unit(minutes % 60, 'minute'));
    const time = new Date(reset * 1000).toLocaleString(locale, {
        weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
    });
    return _('Resets in %s').replace('%s', parts.join(' ')) + ' · ' + time;
}
