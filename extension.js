/* extension.js
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import {Extension, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';

import {readLimits as readCodex} from './providers/codex.js';
import {createSession, readLimits as readCopilot} from './providers/copilot.js';
import {crossings} from './alerts.js';
import {duration, percent} from './ui/format.js';
import {providers} from './providers/index.js';
import {createMenu} from './ui/menu.js';

export default class AiUsage extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._states = [];
        this._button = new PanelMenu.Button(0.5, 'AI Usage');
        this._view = createMenu(this._button, () => this._refresh(), () => this.openPreferences(),
            new Gio.FileIcon({file: this.dir.get_child('usage-symbolic.svg')}),
            new Gio.FileIcon({file: this.dir.get_child('unlimited-symbolic.svg')}));
        this._menuChanged = this._button.menu.connect('open-state-changed', (_menu, open) => {
            this._stopClock();
            if (open) {
                this._view.tick();
                this._clock = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 15, () => {
                    this._view.tick();
                    return GLib.SOURCE_CONTINUE;
                });
            }
        });
        Main.panel.addToStatusArea(this.uuid, this._button);
        this._changed = this._settings.connect('changed', (_settings, key) => {
            if (key === 'interval')
                this._schedule();
            else
                this._render();
        });
        this._schedule();
        this._refresh();
    }

    _stopClock() {
        if (this._clock) {
            GLib.Source.remove(this._clock);
            this._clock = 0;
        }
    }

    _stopTimer() {
        if (this._timer) {
            GLib.Source.remove(this._timer);
            this._timer = 0;
        }
    }

    _schedule() {
        this._stopTimer();
        const seconds = this._settings.get_int('interval') * 60;
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            this._refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _render() {
        this._button.visible = this._states.length > 0;
        this._view.render(this._states, {
            warning: this._settings.get_int('warning'),
            critical: this._settings.get_int('critical'),
        });
    }

    _refresh() {
        const previous = this._states;
        this._states = providers().filter(p => p.path).map(provider => {
            const existing = previous.find(s => s.id === provider.id && s.path === provider.path);
            return existing ?? {...provider, data: null, updated: 0, error: null};
        });
        for (const old of previous) {
            if (!this._states.includes(old))
                this._cancelRequest(old);
        }
        for (const state of this._states) {
            if (!state.busy)
                this._load(state);
        }
        this._render();
    }

    _stopTimeout(state) {
        if (state.timeoutId) {
            GLib.Source.remove(state.timeoutId);
            state.timeoutId = 0;
        }
    }

    _cancelRequest(state) {
        this._stopTimeout(state);
        state.request?.cancel();
        if (state.session) {
            state.session.abort();
            state.session = null;
        }
    }

    async _load(state) {
        const previous = state.data;
        this._stopTimeout(state);
        state.request = new Gio.Cancellable();
        state.timeoutId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 20, () => {
            state.timeoutId = 0;
            state.request.cancel();
            return GLib.SOURCE_REMOVE;
        });
        state.busy = true;
        try {
            if (state.id === 'copilot') {
                state.session ??= createSession();
                state.data = await readCopilot(state.request, state.session);
            } else {
                state.data = await readCodex(state.request);
            }
            state.updated = Math.floor(Date.now() / 1000);
            state.error = null;
        } catch (e) {
            state.error = e.message;
        } finally {
            this._stopTimeout(state);
            state.request = null;
            state.busy = false;
            if (this._states?.includes(state))
                this._render();
        }
        if (!this._states?.includes(state) || state.error || !this._settings.get_boolean('notifications'))
            return;
        const alerts = crossings(previous, state.data, this._settings.get_int('critical'));
        for (const {group, w} of alerts) {
            const name = group.id === state.id ? state.name : state.name + ' · ' + group.name;
            Main.notify(name + ' · ' + _('Low quota'),
                (w.label ?? duration(w.minutes)) + ' · ' + _('%s remaining').replace('%s', percent(w.remaining)));
        }
    }

    disable() {
        this._stopTimer();
        this._stopClock();
        for (const state of this._states)
            this._cancelRequest(state);
        this._settings.disconnect(this._changed);
        this._changed = 0;
        this._button.menu.disconnect(this._menuChanged);
        this._menuChanged = 0;
        this._button.destroy();
        this._button = null;
        this._view = null;
        this._settings = null;
        this._states = null;
    }
}
