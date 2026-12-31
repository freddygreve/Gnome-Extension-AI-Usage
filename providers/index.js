// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';

export function providers(home = GLib.get_home_dir()) {
    return [
        {id: 'codex', name: 'Codex'},
        {id: 'copilot', name: 'GitHub Copilot'},
    ].map(p => {
        const local = GLib.build_filenamev([home, '.local', 'bin', p.id]);
        const path = GLib.find_program_in_path(p.id) ?? GLib.find_program_in_path(local);
        return {...p, path};
    });
}

export function summary(states) {
    const values = states.filter(s => !s.error && Number.isFinite(s.data?.remaining))
        .map(s => s.data.remaining);
    return {
        remaining: values.length ? Math.min(...values) : null,
        error: states.some(s => s.error),
        busy: states.some(s => s.busy),
    };
}
