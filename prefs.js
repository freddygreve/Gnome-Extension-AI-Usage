// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';
import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {providers} from './providers/index.js';

export default class AiUsagePreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({title: 'AI Usage', icon_name: 'preferences-system-symbolic'});
        window.add(page);

        function group(title, description) {
            const section = new Adw.PreferencesGroup({title, description});
            page.add(section);
            return section;
        }
        function spin(section, key, title, lower, upper) {
            const adjustment = new Gtk.Adjustment({
                lower, upper, step_increment: 1, page_increment: 5,
            });
            const row = new Adw.SpinRow({title, adjustment, numeric: true});
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            section.add(row);
            return adjustment;
        }

        const status = group(_('Providers'), _('Only installed command-line tools are queried.'));
        for (const {name, path} of providers()) {
            status.add(new Adw.ActionRow({title: name, subtitle: path ?? _('Not installed or not in the search path'),
                use_markup: false}));
        }

        const updates = group(_('Refresh'), _('You can refresh manually from the menu at any time.'));
        spin(updates, 'interval', _('Refresh interval in minutes'), 1, 1440);
        const colors = group(_('Remaining quota'),
            _('Thresholds apply to the top bar and all bars. Values above the orange threshold are green.'));
        const warning = spin(colors, 'warning', _('Orange up to and including (%)'), 1, 99);
        const critical = spin(colors, 'critical', _('Red up to and including (%)'), 0, 98);
        const alerts = new Adw.SwitchRow({
            title: _('Low quota notifications'),
            subtitle: _('Notify when a quota drops below the red threshold.'),
        });
        settings.bind('notifications', alerts, 'active', Gio.SettingsBindFlags.DEFAULT);
        colors.add(alerts);
        function updateBounds() {
            warning.lower = critical.value + 1;
            critical.upper = warning.value - 1;
        }
        warning.connect('value-changed', updateBounds);
        critical.connect('value-changed', updateBounds);
        updateBounds();
    }
}
