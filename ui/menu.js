// SPDX-License-Identifier: GPL-2.0-or-later
import {summary} from '../providers/index.js';
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import {locale, ageText, duration, level, percent, resetText} from './format.js';

const center = Clutter.ActorAlign.CENTER;

export function createMenu(button, refresh, preferences, gicon, unlimitedIcon) {
    const row = new St.BoxLayout({style_class: 'ai-panel'});
    const icon = new St.Icon({gicon, style_class: 'system-status-icon'});
    const value = new St.Label({y_align: center});
    row.add_child(icon);
    row.add_child(value);
    button.add_child(row);

    const menu = button.menu;
    const header = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
    const titleLabel = new St.Label({style_class: 'ai-title', x_expand: true, y_align: center});
    const reload = new St.Button({
        style_class: 'button ai-refresh', can_focus: true,
        accessible_name: _('Refresh all providers'),
        child: new St.Icon({icon_name: 'view-refresh-symbolic', style_class: 'popup-menu-icon'}),
    });
    reload.connect('clicked', refresh);
    header.add_child(titleLabel);
    header.add_child(reload);
    menu.addMenuItem(header);

    const body = new PopupMenu.PopupBaseMenuItem({reactive: false, can_focus: false});
    const details = new St.BoxLayout({vertical: true, style_class: 'ai-details', x_expand: true});
    const scroll = new St.ScrollView({
        style_class: 'ai-scroll', x_expand: true,
        hscrollbar_policy: St.PolicyType.NEVER, vscrollbar_policy: St.PolicyType.AUTOMATIC,
    });
    scroll.set_child(details);
    body.add_child(scroll);
    menu.addMenuItem(body);
    menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    menu.addAction(_('Settings'), preferences, 'preferences-system-symbolic');

    const addLabel = (text, style_class) => {
        const label = new St.Label({text, style_class});
        details.add_child(label);
        return label;
    };
    let clocks = [];
    function tick() {
        const now = Math.floor(Date.now() / 1000);
        for (const [label, format] of clocks)
            label.text = format(now);
    }

    function addWindow(w, error, thresholds) {
        const line = new St.BoxLayout({style_class: 'ai-window'});
        const color = error ? 'ai-stale' : 'ai-' + level(w.remaining, thresholds);
        line.add_child(new St.Label({text: w.label ?? duration(w.minutes), x_expand: true}));
        line.add_child(new St.Label({
            text: percent(w.remaining),
            style_class: color,
        }));
        details.add_child(line);
        const track = new St.Bin({style_class: 'ai-track'});
        track.child = new St.Widget({
            style_class: 'ai-fill ' + color,
            scale_x: w.remaining / 100,
            x_expand: true,
        });
        details.add_child(track);
        if (w.count)
            addLabel(_('%s available').replace('%s', w.count), 'ai-caption');
        clocks.push([addLabel('', 'ai-caption'), now => resetText(w.reset, now)]);
    }

    function addProvider({name, data, error, updated}, multiple, index, thresholds) {
        if (multiple)
            addLabel(name, index ? 'ai-title ai-group' : 'ai-title');
        if (error) {
            const message = addLabel(error, 'ai-warning');
            message.clutter_text.line_wrap = true;
            message.clutter_text.ellipsize = 0;
            if (data)
                addLabel(_('Stale data') + ': ' + new Date(updated * 1000).toLocaleString(locale), 'ai-caption');
        } else if (!data) {
            addLabel(_('Connecting…'), 'ai-caption');
        }
        for (const [i, group] of (data?.groups ?? []).entries()) {
            if (i)
                addLabel(group.name, 'ai-title ai-group');
            for (const w of group.windows)
                addWindow(w, error, thresholds);
        }
        if (updated && !error) {
            clocks.push([addLabel('', 'ai-caption ai-updated'), now => {
                const age = Math.max(0, Math.floor((now - updated) / 60));
                return _('Last updated') + ': ' + ageText(age);
            }]);
        }
    }

    function render(states, thresholds) {
        const {remaining, error, busy} = summary(states);
        const title = states.length === 1 ? states[0].name : 'AI Usage';
        reload.reactive = !busy;
        titleLabel.text = busy ? title + ': ' + _('Refreshing…') : title;
        clocks = [];
        details.destroy_all_children();
        row.style_class = 'ai-panel';
        value.visible = remaining !== null;
        let status = '';
        if (error) {
            icon.icon_name = 'dialog-warning-symbolic';
            status = _('Refresh failed');
        } else if (remaining === null) {
            if (busy)
                icon.icon_name = 'content-loading-symbolic';
            else
                icon.gicon = unlimitedIcon;
            status = busy ? _('Connecting…') : _('No metered quotas');
        } else {
            icon.gicon = gicon;
        }
        value.text = value.visible ? percent(remaining) : '';
        if (value.visible)
            row.add_style_class_name('ai-' + level(remaining, thresholds));
        button.accessible_name = [title, value.text, status].filter(Boolean).join(' ');
        const visible = states.filter(s => !s.data || s.error || s.data.groups.length);
        visible.forEach((state, index) => addProvider(state, states.length > 1, index, thresholds));
        if (!visible.length && states.length)
            addLabel(_('No metered quotas'), 'ai-caption');
        tick();
    }
    return {render, tick};
}
