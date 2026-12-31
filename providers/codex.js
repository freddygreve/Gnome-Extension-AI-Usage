// SPDX-License-Identifier: GPL-2.0-or-later
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export function parseLimits(result) {
    const limits = new Map(Object.entries(result?.rateLimitsByLimitId ?? {}));
    const fallback = result?.rateLimits;
    const id = fallback?.limitId ?? 'codex';
    if (fallback && !limits.has(id))
        limits.set(id, fallback);

    const groups = [];
    for (const [key, limit] of limits) {
        const windows = [limit?.primary, limit?.secondary]
            .filter(w => Number.isFinite(w?.usedPercent))
            .map(w => ({
                remaining: Math.max(0, Math.min(100, 100 - w.usedPercent)),
                minutes: w.windowDurationMins,
                reset: w.resetsAt,
            }));
        if (windows.length)
            groups.push({id: key, name: key === 'codex' ? 'Codex' : limit.limitName || key, windows});
    }
    const main = groups.find(g => g.id === 'codex');
    if (!main)
        throw new Error(_('No Codex limits available. Check your ChatGPT login with “codex login”.'));
    return {
        remaining: Math.min(...main.windows.map(w => w.remaining)),
        groups: [main, ...groups.filter(g => g !== main)],
    };
}

function send(stream, messages, cancel) {
    const bytes = new TextEncoder().encode(messages.map(m => JSON.stringify(m)).join('\n') + '\n');
    return new Promise((resolve, reject) => {
        stream.write_all_async(bytes, GLib.PRIORITY_DEFAULT, cancel, (s, res) => {
            try {
                resolve(s.write_all_finish(res));
            } catch (e) {
                reject(e);
            }
        });
    });
}

async function response(stream, id, cancel) {
    while (true) {
        const line = await new Promise((resolve, reject) => {
            stream.read_line_async(GLib.PRIORITY_DEFAULT, cancel, (s, res) => {
                try {
                    resolve(s.read_line_finish_utf8(res)[0]);
                } catch (e) {
                    reject(e);
                }
            });
        });
        if (line === null)
            throw new Error(_('Codex closed the connection.'));
        const msg = JSON.parse(line);
        if (msg.id !== id || msg.method)
            continue;
        if (msg.error) {
            if (/auth|login|sign.?in|401|chatgpt account/i.test(msg.error.message))
                throw new Error(_('Sign in to ChatGPT with “codex login”.'));
            throw new Error(_('Codex request failed. Check your connection.'));
        }
        return msg.result;
    }
}

export async function readLimits(cancel) {
    const exe = GLib.find_program_in_path('codex') ??
        GLib.find_program_in_path(GLib.build_filenamev([GLib.get_home_dir(), '.local', 'bin', 'codex']));
    if (!exe)
        throw new Error(_('Codex CLI is missing from the GNOME Shell search path.'));
    const flags = Gio.SubprocessFlags;
    const proc = Gio.Subprocess.new([exe, 'app-server'],
        flags.STDIN_PIPE | flags.STDOUT_PIPE | flags.STDERR_SILENCE);
    const input = new Gio.DataInputStream({base_stream: proc.get_stdout_pipe()});
    const output = proc.get_stdin_pipe();
    const handler = cancel.connect(() => proc.force_exit());
    try {
        await send(output, [{id: 1, method: 'initialize', params: {
            clientInfo: {name: 'gnome_ai_usage', title: 'AI Usage', version: '1.0'},
        }}], cancel);
        await response(input, 1, cancel);
        await send(output, [
            {method: 'initialized'},
            {id: 2, method: 'account/rateLimits/read'},
        ], cancel);
        return parseLimits(await response(input, 2, cancel));
    } catch (e) {
        if (cancel.is_cancelled())
            throw new Error(_('Codex request timed out.'));
        throw e;
    } finally {
        // EOF lets the server finish its own cleanup. The timeout still applies.
        output.close(null);
        await new Promise(resolve => {
            proc.wait_async(null, (process, result) => {
                process.wait_finish(result);
                resolve();
            });
        });
        cancel.disconnect(handler);
        input.close(null);
    }
}
