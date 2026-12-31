// SPDX-License-Identifier: GPL-2.0-or-later
import {gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import Secret from 'gi://Secret?version=1';
import Soup from 'gi://Soup?version=3.0';
import {locale} from '../ui/format.js';
import GLib from 'gi://GLib';

const loginHint = () => _('Sign in to GitHub.com with “copilot login”.');

export function parseLimits(result) {
    const labels = {
        premium_interactions: result.token_based_billing ? _('AI credits') : _('Premium requests'),
        chat: _('Chat'),
        completions: _('Code completions'),
    };
    const date = result.quota_reset_date_utc || result.quota_reset_date;
    const fallback = date ? Date.parse(date) / 1000 : null;
    const windows = [];
    let unlimited = false;
    for (const [id, q] of Object.entries(result.quota_snapshots ?? {})) {
        if (!q || q.has_quota === false)
            continue;
        const label = labels[id] ?? id.replaceAll('_', ' ');
        if (q.unlimited) {
            unlimited = true;
            continue;
        }
        const total = q.entitlement;
        const left = q.quota_remaining ?? q.remaining;
        const count = Number.isFinite(left) && Number.isFinite(total) && total > 0;
        const percent = q.percent_remaining ?? (count ? left * 100 / total : null);
        if (!Number.isFinite(percent))
            continue;
        const reset = q.quota_reset_at > 0 ? q.quota_reset_at : fallback;
        windows.push({
            id, label, reset, remaining: Math.max(0, Math.min(100, percent)),
            count: count ? `${left.toLocaleString(locale)} / ${total.toLocaleString(locale)}` : null,
        });
    }
    if (!windows.length && !unlimited)
        throw new Error(_('GitHub returned no usable Copilot quotas.'));
    if (!windows.length)
        return {remaining: null, groups: []};
    return {remaining: Math.min(...windows.map(w => w.remaining)),
        groups: [{id: 'copilot', name: 'GitHub Copilot', windows}]};
}

function asyncCall(start, finish) {
    return new Promise((resolve, reject) => {
        start((_source, result) => {
            try {
                resolve(finish(result));
            } catch (e) {
                reject(e);
            }
        });
    });
}

async function tokenForGitHub(cancel) {
    // Look up metadata first. Never send an Enterprise credential to github.com.
    const schema = new Secret.Schema('org.freedesktop.Secret.Generic',
        Secret.SchemaFlags.DONT_MATCH_NAME, {service: Secret.SchemaAttributeType.STRING});
    const items = await asyncCall(cb => Secret.password_search(schema,
        {service: 'copilot-cli'}, Secret.SearchFlags.ALL, cancel, cb),
    res => Secret.password_search_finish(res));
    const matches = items.filter(item =>
        /^https:\/\/github\.com:[^:\s]+(:github)?$/i.test(item.get_attributes().username));
    if (!matches.length)
        throw new Error(loginHint());
    const item = matches.sort((a, b) => b.get_modified() - a.get_modified())[0];
    if (item.get_locked())
        throw new Error(_('Unlock the GNOME keyring.'));
    await asyncCall(cb => item.load_secret(cancel, cb), res => item.load_secret_finish(res));
    const token = item.get_secret()?.get_text();
    if (!token || !/^gho_[a-zA-Z0-9_]+$/.test(token))
        throw new Error(loginHint());
    return token;
}

export function createSession() {
    return new Soup.Session({user_agent: 'GnomeExtensionAIUsage/1.0', timeout: 15});
}

export async function readLimits(cancel, session) {
    try {
        const token = await tokenForGitHub(cancel);
        cancel.set_error_if_cancelled();
        const msg = Soup.Message.new('GET', 'https://api.github.com/copilot_internal/user');
        msg.add_flags(Soup.MessageFlags.NO_REDIRECT);
        const headers = msg.get_request_headers();
        headers.replace('Accept', 'application/vnd.github+json');
        headers.replace('Cache-Control', 'no-cache');
        headers.replace('X-GitHub-Api-Version', '2026-03-10');
        headers.replace('Authorization', 'Bearer ' + token);
        const bytes = await asyncCall(cb => session.send_and_read_async(msg,
            GLib.PRIORITY_DEFAULT, cancel, cb), res => session.send_and_read_finish(res));
        if (msg.status_code === 401)
            throw new Error(loginHint());
        if (msg.status_code !== 200)
            throw new Error(_('Copilot request failed') + ` (HTTP ${msg.status_code})`);
        let result;
        try {
            result = JSON.parse(new TextDecoder().decode(bytes.get_data()));
        } catch {
            throw new Error(_('Invalid response from GitHub.'));
        }
        return parseLimits(result);
    } catch (e) {
        if (cancel.is_cancelled())
            throw new Error(_('Copilot request timed out.'));
        throw e;
    }
}
